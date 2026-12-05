import type {
  OpenTunnelConnection,
  OpenTunnelEffectClient,
  OpenTunnelStorageError,
} from "@opentunnel/client/effect";
import {
  OpenTunnelClient,
  OpenTunnelClientError,
} from "@opentunnel/client/effect";
import {
  Cause,
  Context,
  Data,
  Duration,
  Effect,
  Exit,
  Fiber,
  Layer,
  Option,
  Ref,
  Result,
  Schema,
  Scope as ScopeModule,
  Semaphore,
} from "effect";
import { HttpClientError } from "effect/http";
import type { SchemaError } from "effect/Schema";
import type { SqlError } from "effect/sql/SqlError";

import { DeploymentHost } from "./deployment-host";
import { DeploymentStore } from "./deployment-store";
import { deploymentRoute, routeName, routeTarget } from "./publications";
import { openPublicIngress } from "./tunnel-ingress";
import {
  MachineTunnel,
  TUNNEL_PROFILE,
  TunnelEnrollmentBusy,
  TunnelOwnerMismatch,
} from "./tunnel-machine";
import type {
  MachineTunnelService,
  OwnerBinding,
  TunnelIdentityUnusable,
} from "./tunnel-machine";
import { ShareOrigin, shareOriginLayer } from "./tunnel-origin";
import { machineTunnelStorage } from "./tunnel-storage";

export interface PublicationsService {
  readonly publicUrl: (deploymentId: string) => string | undefined;
  readonly publish: (
    deploymentId: string,
    shareToken?: string
  ) => Effect.Effect<string, PublishFailure | SqlError>;
  readonly unpublish: (
    deploymentId: string
  ) => Effect.Effect<void, PublishFailure | SqlError>;
  readonly restore: Effect.Effect<void>;
}

export interface PublicationStore {
  readonly read: (
    deploymentId: string
  ) => Effect.Effect<
    { readonly status: string } | undefined,
    SchemaError | SqlError
  >;
  readonly saved: Effect.Effect<
    readonly { readonly deploymentId: string }[],
    SchemaError | SqlError
  >;
  readonly publish: (deploymentId: string) => Effect.Effect<void, SqlError>;
  readonly unpublish: (deploymentId: string) => Effect.Effect<void, SqlError>;
}

export interface PublicationsHost {
  readonly url: (deploymentId: string) => string;
}

export interface TunnelConnection {
  readonly hostname: string;
  readonly closed: Effect.Effect<void, PublishFailure>;
  readonly close: Effect.Effect<void>;
}

export type EnrollmentFailure =
  | OpenTunnelClientError
  | TunnelIdentityUnusable
  | TunnelEnrollmentBusy;

export interface TunnelBridge {
  readonly connect: (
    routeName: string,
    target: string
  ) => Effect.Effect<
    TunnelConnection,
    OpenTunnelClientError | OpenTunnelStorageError,
    ScopeModule.Scope
  >;
  readonly createWithShareToken: (
    shareToken: string,
    owner: OwnerBinding
  ) => Effect.Effect<void, EnrollmentFailure | TunnelOwnerMismatch>;
}

export type PublishFailureReason =
  | "not-ready"
  | "identity-unusable"
  | "enrollment-blocked"
  | "tunnel-unavailable"
  | "route-rejected"
  | "owner-mismatch";

export class PublishFailure extends Data.TaggedError("PublishFailure")<{
  readonly reason: PublishFailureReason;
  readonly message: string;
}> {}

const RECONNECT_DELAY = Duration.seconds(30);
const CONNECT_TIMEOUT = Duration.seconds(20);

const refusalStatuses = [400, 401, 403] as const;

const refused = (cause?: { readonly message: string }) =>
  new PublishFailure({
    reason: "route-rejected",
    message:
      cause === undefined
        ? "The tunnel did not accept the route"
        : `The tunnel did not accept the route: ${cause.message}`,
  });
const enrollmentBlocked = () =>
  new PublishFailure({
    reason: "enrollment-blocked",
    message:
      "A recent shared tunnel creation may still be in progress; the certificate quota must not be spent twice. Retry later.",
  });

const identityUnusable = () =>
  new PublishFailure({
    reason: "identity-unusable",
    message:
      "The shared tunnel identity is unreadable; it was not replaced. Fix or remove the machine tunnel state manually.",
  });

const mapMachineFailure = (
  error: TunnelIdentityUnusable | TunnelEnrollmentBusy
): PublishFailure =>
  error instanceof TunnelEnrollmentBusy
    ? enrollmentBlocked()
    : identityUnusable();

const ownerMismatch = () =>
  new PublishFailure({
    reason: "owner-mismatch",
    message:
      "This machine's shared tunnel belongs to another account. Remove the machine tunnel state to enroll a new tunnel, or publish with the original account.",
  });

const mapEnrollmentFailure = (
  error: EnrollmentFailure | TunnelOwnerMismatch
): PublishFailure => {
  if (error instanceof TunnelOwnerMismatch) {
    return ownerMismatch();
  }
  if (error instanceof OpenTunnelClientError) {
    return refused(error);
  }
  return mapMachineFailure(error);
};

const toConnection = (connection: OpenTunnelConnection): TunnelConnection => ({
  hostname: connection.tunnel.hostname,
  closed: connection.closed.pipe(Effect.mapError(refused)),
  close: Effect.asVoid(connection.close),
});

const isRefusedResponse = (cause: unknown): number | undefined => {
  if (!HttpClientError.isHttpClientError(cause)) {
    return undefined;
  }
  const status = cause.response?.status;
  return refusalStatuses.some((value) => value === status) ? status : undefined;
};

const refusalStatusOf = (error: OpenTunnelClientError): number | undefined =>
  isRefusedResponse(error.cause);

const enrollWithShareToken = (
  machine: MachineTunnelService,
  api: string,
  shareToken: string,
  owner: OwnerBinding
): Effect.Effect<void, EnrollmentFailure | TunnelOwnerMismatch> =>
  machine.withClaim(
    Effect.gen(function* () {
      const state = yield* machine.read;
      if (state.identity !== undefined) {
        return yield* machine.bindOwner(owner);
      }
      const bound = yield* Effect.result(machine.bindOwner(owner));
      if (Result.isFailure(bound)) {
        return yield* new TunnelOwnerMismatch({
          message:
            "This machine's shared tunnel belongs to another account. Remove the machine tunnel state to enroll a new tunnel, or publish with the original account.",
        });
      }
      yield* machine.settleMarker;
      yield* machine.beginCreate;
      const outcome = yield* Effect.exit(
        Effect.scoped(
          Effect.flatMap(
            Effect.map(
              Layer.build(
                OpenTunnelClient.layer({
                  api,
                  authToken: shareToken,
                  storage: machineTunnelStorage(machine),
                })
              ),
              (context) => Context.get(context, OpenTunnelClient)
            ),
            (client) => client.tunnel.create({ profile: TUNNEL_PROFILE })
          )
        )
      );
      if (Exit.isSuccess(outcome)) {
        yield* machine.markCreated(outcome.value);
        return yield* Effect.void;
      }
      const error = Option.getOrUndefined(Cause.findErrorOption(outcome.cause));
      if (
        error instanceof OpenTunnelClientError &&
        refusalStatuses.some((value) => value === refusalStatusOf(error))
      ) {
        yield* machine.markRefused;
        return yield* error;
      }
      return yield* new OpenTunnelClientError({
        message:
          "The shared tunnel enrollment outcome is uncertain; the certificate quota marker was kept",
        cause: Cause.hasInterrupts(outcome.cause) ? undefined : outcome.cause,
      });
    })
  );

export const machineTunnelBridge = (input: {
  readonly client: OpenTunnelEffectClient;
  readonly machine: MachineTunnelService;
  readonly api: string;
}): TunnelBridge => ({
  connect: (name, target) =>
    Effect.map(
      input.client.tunnel.connect({
        profile: TUNNEL_PROFILE,
        routes: { [name]: target },
        onRouteConflict: "retry",
      }),
      toConnection
    ),
  createWithShareToken: (shareToken, owner) =>
    enrollWithShareToken(input.machine, input.api, shareToken, owner),
});

const TokenClaims = Schema.Struct({
  iss: Schema.String,
  sub: Schema.String,
});

export const tokenOwner = (token: string): OwnerBinding => {
  const [header, payload] = token.split(".");
  if (header === undefined || payload === undefined) {
    return { issuer: "", subject: "", api: "" };
  }
  try {
    const claims: unknown = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf-8")
    );
    const decoded = Schema.decodeUnknownSync(TokenClaims)(claims);
    return { issuer: decoded.iss, subject: decoded.sub, api: "" };
  } catch {
    return { issuer: "", subject: "", api: "" };
  }
};

const machineClientLayer = Layer.unwrap(
  Effect.all([MachineTunnel, ShareOrigin]).pipe(
    Effect.map(([machine, origin]) =>
      OpenTunnelClient.layer({
        api: origin.api,
        storage: machineTunnelStorage(machine),
      })
    )
  )
);

interface PublicationsState {
  readonly gateway: Awaited<ReturnType<typeof openPublicIngress>> | undefined;
  readonly routes: ReadonlyMap<string, TunnelConnection>;
}

const emptyPublicationsState: PublicationsState = {
  gateway: undefined,
  routes: new Map(),
};

export const openPublications = (input: {
  readonly store: PublicationStore;
  readonly host: PublicationsHost;
  readonly machine: MachineTunnelService;
  readonly bridge: TunnelBridge;
  readonly owner: (shareToken: string) => OwnerBinding;
}): Effect.Effect<PublicationsService, never, ScopeModule.Scope> =>
  Effect.gen(function* () {
    const scope = yield* Effect.scope;
    const stateRef = yield* Ref.make(emptyPublicationsState);
    const guard = yield* Semaphore.make(1);
    let cursor = 0;

    const ensureIngress = Effect.gen(function* () {
      const current = yield* Ref.get(stateRef);
      if (current.gateway !== undefined) {
        return current.gateway;
      }
      const gateway = yield* Effect.promise(async () => openPublicIngress());
      yield* Ref.update(stateRef, (state) => ({ ...state, gateway }));
      return gateway;
    });

    const connectRoute = Effect.fnUntraced(function* (deploymentId: string) {
      const registered = yield* Ref.get(stateRef);
      const existing = registered.routes.get(deploymentId);
      if (existing !== undefined) {
        return existing;
      }
      const name = routeName(deploymentId);
      const gateway = yield* ensureIngress;
      const fiber = yield* Effect.forkIn(scope)(
        Effect.timeout(
          Effect.provideService(
            input.bridge.connect(name, gateway.target),
            ScopeModule.Scope,
            scope
          ),
          CONNECT_TIMEOUT
        )
      );
      const connection = yield* Fiber.join(fiber);
      const attached = yield* Ref.get(stateRef);
      attached.gateway?.add(
        routeTarget(deploymentRoute(connection.hostname, deploymentId)),
        input.host.url(deploymentId)
      );
      yield* Ref.update(stateRef, (state) => ({
        ...state,
        routes: new Map([...state.routes, [deploymentId, connection]]),
      }));
      return connection;
    });

    const detachRoute = (deploymentId: string) =>
      Effect.gen(function* () {
        const current = yield* Ref.get(stateRef);
        const connection = current.routes.get(deploymentId);
        if (connection === undefined) {
          return;
        }
        yield* Ref.update(stateRef, (state) => {
          const routes = new Map(state.routes);
          routes.delete(deploymentId);
          return { ...state, routes };
        });
        const url = deploymentRoute(connection.hostname, deploymentId);
        current.gateway?.remove(routeTarget(url));
        yield* Effect.ignore(connection.close);
      });

    const attach = (deploymentId: string) =>
      Effect.gen(function* () {
        const connection = yield* connectRoute(deploymentId);
        const url = deploymentRoute(connection.hostname, deploymentId);
        yield* input.store.publish(deploymentId);
        return url;
      }).pipe(
        Effect.catch((error) =>
          Effect.gen(function* () {
            yield* detachRoute(deploymentId);
            if (error instanceof Cause.TimeoutError) {
              return yield* new PublishFailure({
                reason: "tunnel-unavailable",
                message:
                  "The tunnel did not admit the route within 20 seconds; retry when the network is reachable",
              });
            }
            if (error instanceof OpenTunnelClientError) {
              return yield* refused(error);
            }
            return yield* new PublishFailure({
              reason: "tunnel-unavailable",
              message: "The deployment could not be published",
            });
          })
        )
      );

    const publish = (deploymentId: string, shareToken?: string) =>
      guard.withPermits(1)(
        Effect.gen(function* () {
          const deployment = yield* input.store.read(deploymentId).pipe(
            Effect.catch(
              () =>
                new PublishFailure({
                  reason: "not-ready",
                  message: "Deployment records could not be read",
                })
            )
          );
          if (deployment?.status !== "ready") {
            return yield* new PublishFailure({
              reason: "not-ready",
              message: "Only a ready deployment can be published",
            });
          }
          const state = yield* Effect.mapError(
            input.machine.read,
            mapMachineFailure
          );
          if (state.identity === undefined) {
            if (shareToken === undefined) {
              return yield* new PublishFailure({
                reason: "route-rejected",
                message:
                  "Publishing needs a tunnel enrollment: log in with 'devver auth login' and publish again",
              });
            }
            yield* Effect.mapError(
              input.bridge.createWithShareToken(
                shareToken,
                input.owner(shareToken)
              ),
              mapEnrollmentFailure
            );
          } else if (shareToken !== undefined) {
            const current = input.owner(shareToken);
            if (state.owner === undefined) {
              if (current.issuer !== "" && current.subject !== "") {
                yield* Effect.mapError(
                  input.machine.bindOwner(current),
                  (error) =>
                    error instanceof TunnelOwnerMismatch
                      ? ownerMismatch()
                      : identityUnusable()
                );
              }
            } else if (
              state.owner.issuer !== current.issuer ||
              state.owner.subject !== current.subject
            ) {
              return yield* ownerMismatch();
            }
          }
          return yield* attach(deploymentId);
        })
      );

    const unpublish = (deploymentId: string) =>
      guard.withPermits(1)(
        Effect.gen(function* () {
          yield* detachRoute(deploymentId);
          yield* input.store.unpublish(deploymentId);
        })
      );

    const restore = Effect.gen(function* () {
      const saved = yield* Effect.orElseSucceed(input.store.saved, () => []);
      for (const { deploymentId } of saved) {
        const deployment = yield* Effect.orElseSucceed(
          input.store.read(deploymentId),
          () => undefined
        );
        if (deployment?.status !== "ready") {
          continue;
        }
        yield* Effect.ignore(guard.withPermits(1)(attach(deploymentId)));
      }
    });

    const monitor = Effect.forever(
      Effect.gen(function* () {
        yield* Effect.sleep(RECONNECT_DELAY);
        const intent = yield* guard.withPermits(1)(
          Effect.gen(function* () {
            const saved = yield* Effect.orElseSucceed(
              input.store.saved,
              () => []
            );
            const { routes } = yield* Ref.get(stateRef);
            return saved
              .map((row) => row.deploymentId)
              .find((deploymentId) => !routes.has(deploymentId));
          })
        );
        if (intent !== undefined) {
          const deployment = yield* Effect.orElseSucceed(
            input.store.read(intent),
            () => undefined
          );
          if (deployment?.status === "ready") {
            yield* Effect.ignore(guard.withPermits(1)(attach(intent)));
          }
        }
        const watched = yield* guard.withPermits(1)(
          Effect.gen(function* () {
            const state = yield* Ref.get(stateRef);
            const names = [...state.routes.keys()];
            const name = names[cursor % names.length];
            if (name === undefined) {
              return undefined;
            }
            cursor += 1;
            return state.routes.get(name);
          })
        );
        if (watched !== undefined) {
          const exit = yield* Effect.exit(watched.closed);
          yield* guard.withPermits(1)(
            Effect.gen(function* () {
              const latest = yield* Ref.get(stateRef);
              const owned = [...latest.routes.entries()].find(
                ([, connection]) => connection === watched
              );
              if (owned === undefined || !Exit.isFailure(exit)) {
                return;
              }
              yield* detachRoute(owned[0]);
            })
          );
        }
        yield* Effect.sleep(RECONNECT_DELAY);
      })
    );

    yield* Effect.addFinalizer(() =>
      Effect.gen(function* () {
        const { gateway, routes } = yield* Ref.get(stateRef);
        for (const connection of routes.values()) {
          yield* Effect.ignore(connection.close);
        }
        if (gateway !== undefined) {
          yield* Effect.ignore(Effect.promise(async () => gateway.close()));
        }
      })
    );
    yield* Effect.forkIn(scope)(Effect.ignore(monitor));
    yield* Effect.forkIn(scope)(Effect.ignore(restore));

    return {
      publicUrl: (deploymentId) => {
        const connection = Ref.getUnsafe(stateRef).routes.get(deploymentId);
        return connection === undefined
          ? undefined
          : deploymentRoute(connection.hostname, deploymentId);
      },
      publish,
      unpublish,
      restore,
    } satisfies PublicationsService;
  });
export const Publications = Context.Service<PublicationsService>(
  "devver/server/Publications"
);

export const publicationsLayer = Layer.effect(
  Publications,
  Effect.gen(function* () {
    const machine = yield* MachineTunnel;
    const store = yield* DeploymentStore;
    const host = yield* DeploymentHost;
    const client = yield* OpenTunnelClient;
    const origin = yield* ShareOrigin;
    return yield* openPublications({
      store: {
        read: (deploymentId) =>
          Effect.map(store.read(deploymentId), (deployment) =>
            deployment === undefined ? undefined : { status: deployment.status }
          ),
        saved: store.publications,
        publish: store.publish,
        unpublish: store.unpublish,
      },
      host,
      machine,
      bridge: machineTunnelBridge({ client, machine, api: origin.api }),
      owner: tokenOwner,
    });
  })
).pipe(Layer.provide(machineClientLayer), Layer.provide(shareOriginLayer));
