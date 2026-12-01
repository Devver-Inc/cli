import type {
  OpenTunnelConnection,
  OpenTunnelEffectClient,
  OpenTunnelRoutes,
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
} from "./tunnel-machine";
import type {
  MachineTunnelService,
  TunnelIdentityUnusable,
} from "./tunnel-machine";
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
  readonly setRoutes: (
    routes: OpenTunnelRoutes
  ) => Effect.Effect<void, PublishFailure>;
  readonly closed: Effect.Effect<void, PublishFailure>;
  readonly close: Effect.Effect<void>;
}

export type EnrollmentFailure =
  | OpenTunnelClientError
  | TunnelIdentityUnusable
  | TunnelEnrollmentBusy;

export interface TunnelBridge {
  readonly connect: (
    routes: OpenTunnelRoutes
  ) => Effect.Effect<
    TunnelConnection,
    OpenTunnelClientError | OpenTunnelStorageError,
    ScopeModule.Scope
  >;
  readonly createWithShareToken: (
    shareToken: string
  ) => Effect.Effect<void, EnrollmentFailure>;
}

export type PublishFailureReason =
  | "not-ready"
  | "identity-unusable"
  | "enrollment-blocked"
  | "tunnel-unavailable"
  | "route-rejected";

export class PublishFailure extends Data.TaggedError("PublishFailure")<{
  readonly reason: PublishFailureReason;
  readonly message: string;
}> {}

const SHARE_API = "https://share.dev.devver.app";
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

const mapEnrollmentFailure = (error: EnrollmentFailure): PublishFailure =>
  error instanceof OpenTunnelClientError
    ? refused(error)
    : mapMachineFailure(error);

const toConnection = (connection: OpenTunnelConnection): TunnelConnection => ({
  hostname: connection.tunnel.hostname,
  setRoutes: (routes) =>
    connection.setRoutes(routes).pipe(Effect.mapError(refused)),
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
  shareToken: string
): Effect.Effect<void, EnrollmentFailure> =>
  machine.withClaim(
    Effect.gen(function* () {
      const state = yield* machine.read;
      if (state.identity !== undefined) {
        return yield* Effect.void;
      }
      yield* machine.settleMarker;
      yield* machine.beginCreate;
      const outcome = yield* Effect.exit(
        Effect.scoped(
          Effect.flatMap(
            Effect.map(
              Layer.build(
                OpenTunnelClient.layer({
                  api: SHARE_API,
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
}): TunnelBridge => ({
  connect: (routes) =>
    Effect.map(
      input.client.tunnel.connect({
        profile: TUNNEL_PROFILE,
        routes,
        onRouteConflict: "retry",
      }),
      toConnection
    ),
  createWithShareToken: (shareToken) =>
    enrollWithShareToken(input.machine, shareToken),
});

const machineClientLayer = Layer.unwrap(
  Effect.map(MachineTunnel, (machine) =>
    OpenTunnelClient.layer({
      api: SHARE_API,
      storage: machineTunnelStorage(machine),
    })
  )
);

interface PublicationsState {
  readonly gateway: Awaited<ReturnType<typeof openPublicIngress>> | undefined;
  readonly connection: TunnelConnection | undefined;
  readonly published: ReadonlyMap<string, string>;
  readonly withdrawn: ReadonlySet<string>;
}

const emptyPublicationsState: PublicationsState = {
  gateway: undefined,
  connection: undefined,
  published: new Map(),
  withdrawn: new Set(),
};

export const openPublications = (input: {
  readonly store: PublicationStore;
  readonly host: PublicationsHost;
  readonly machine: MachineTunnelService;
  readonly bridge: TunnelBridge;
}): Effect.Effect<PublicationsService, never, ScopeModule.Scope> =>
  Effect.gen(function* () {
    const scope = yield* Effect.scope;
    const stateRef = yield* Ref.make(emptyPublicationsState);
    const guard = yield* Semaphore.make(1);
    const connectHere = (routes: OpenTunnelRoutes) =>
      Effect.provideService(
        input.bridge.connect(routes),
        ScopeModule.Scope,
        scope
      );

    const setGateway = (gateway: PublicationsState["gateway"]) =>
      Ref.update(stateRef, (state) => ({ ...state, gateway }));
    const setConnection = (connection: TunnelConnection | undefined) =>
      Ref.update(stateRef, (state) => ({ ...state, connection }));
    const withdraw = (deploymentId: string) =>
      Ref.update(stateRef, (state) => ({
        ...state,
        published: new Map(
          [...state.published].filter(([id]) => id !== deploymentId)
        ),
        withdrawn: new Set([...state.withdrawn, deploymentId]),
      }));

    const ensureIngress = Effect.gen(function* () {
      const state = yield* Ref.get(stateRef);
      if (state.gateway !== undefined) {
        return state.gateway;
      }
      const gateway = yield* Effect.promise(async () => openPublicIngress());
      yield* setGateway(gateway);
      return gateway;
    });

    const synchronize = Effect.gen(function* () {
      const state = yield* Ref.get(stateRef);
      if (state.published.size === 0) {
        if (state.connection === undefined) {
          return;
        }
        yield* setConnection(undefined);
        yield* Effect.ignore(state.connection.close);
        return;
      }
      const gateway = yield* ensureIngress;
      const routes = Object.fromEntries(
        [...state.published.keys()].map((deploymentId) => [
          routeName(deploymentId),
          gateway.target,
        ])
      );
      if (state.connection === undefined) {
        const fiber = yield* Effect.forkIn(scope)(
          Effect.timeout(connectHere(routes), CONNECT_TIMEOUT)
        );
        yield* setConnection(yield* Fiber.join(fiber));
        return;
      }
      yield* state.connection.setRoutes(routes);
    });

    const detachIngress = (url: string | undefined) =>
      url === undefined || url === ""
        ? Effect.void
        : Effect.gen(function* () {
            const state = yield* Ref.get(stateRef);
            state.gateway?.remove(routeTarget(url));
          });

    const revoke = (deploymentId: string) =>
      Effect.gen(function* () {
        const url = (yield* Ref.get(stateRef)).published.get(deploymentId);
        yield* withdraw(deploymentId);
        yield* detachIngress(url);
      });

    const attach = (deploymentId: string) =>
      Effect.gen(function* () {
        yield* Ref.update(stateRef, (state) => ({
          ...state,
          published: new Map([
            ...state.published,
            [deploymentId, state.published.get(deploymentId) ?? ""],
          ]),
        }));
        yield* synchronize;
        const { connection } = yield* Ref.get(stateRef);
        if (connection === undefined) {
          return yield* refused();
        }
        const url = deploymentRoute(connection.hostname, deploymentId);
        const gateway = yield* ensureIngress;
        gateway.add(routeTarget(url), input.host.url(deploymentId));
        yield* Ref.update(stateRef, (state) => ({
          ...state,
          published: new Map([...state.published, [deploymentId, url]]),
        }));
        yield* input.store.publish(deploymentId);
        return url;
      }).pipe(
        Effect.catchCause((cause) =>
          Effect.gen(function* () {
            yield* revoke(deploymentId);
            yield* Effect.ignore(input.store.unpublish(deploymentId));
            yield* Effect.ignore(synchronize);
            const error = Option.getOrUndefined(Cause.findErrorOption(cause));
            if (error instanceof PublishFailure) {
              return yield* error;
            }
            return yield* error instanceof OpenTunnelClientError
              ? refused(error)
              : new PublishFailure({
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
          if (state.identity === undefined && shareToken === undefined) {
            return yield* new PublishFailure({
              reason: "route-rejected",
              message:
                "Publishing needs a tunnel enrollment: log in with 'devver auth login' and publish again",
            });
          }
          if (state.identity === undefined && shareToken !== undefined) {
            yield* Effect.mapError(
              input.bridge.createWithShareToken(shareToken),
              mapEnrollmentFailure
            );
          }
          return yield* attach(deploymentId);
        })
      );

    const unpublish = (deploymentId: string) =>
      guard.withPermits(1)(
        Effect.gen(function* () {
          yield* revoke(deploymentId);
          yield* input.store.unpublish(deploymentId);
          yield* Effect.ignore(synchronize);
        })
      );

    const restore = Effect.gen(function* () {
      const saved = yield* Effect.orElseSucceed(input.store.saved, () => []);
      for (const { deploymentId } of saved) {
        if ((yield* Ref.get(stateRef)).withdrawn.has(deploymentId)) {
          continue;
        }
        const deployment = yield* Effect.orElseSucceed(
          input.store.read(deploymentId),
          () => undefined
        );
        if (deployment?.status === "ready") {
          yield* Effect.ignore(publish(deploymentId));
        }
      }
    });

    const monitor = Effect.forever(
      Effect.gen(function* () {
        const watched = yield* guard.withPermits(1)(
          Effect.gen(function* () {
            const state = yield* Ref.get(stateRef);
            if (state.connection !== undefined) {
              return state.connection;
            }
            if (state.published.size > 0) {
              yield* Effect.ignore(synchronize);
            }
            return undefined;
          })
        );
        if (watched !== undefined) {
          const exit = yield* Effect.exit(watched.closed);
          yield* guard.withPermits(1)(
            Effect.gen(function* () {
              const latest = yield* Ref.get(stateRef);
              if (latest.connection !== watched) {
                return;
              }
              if (Exit.isFailure(exit)) {
                yield* setConnection(undefined);
                if (latest.published.size > 0) {
                  yield* Effect.ignore(synchronize);
                }
              }
            })
          );
        }
        yield* Effect.sleep(RECONNECT_DELAY);
      })
    );

    yield* Effect.addFinalizer(() =>
      Effect.gen(function* () {
        const { gateway } = yield* Ref.get(stateRef);
        if (gateway !== undefined) {
          yield* Effect.ignore(Effect.promise(async () => gateway.close()));
        }
      })
    );
    yield* Effect.forkIn(scope)(Effect.ignore(monitor));
    yield* Effect.forkIn(scope)(Effect.ignore(restore));

    return {
      publicUrl: (deploymentId) =>
        Ref.getUnsafe(stateRef).published.get(deploymentId),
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
      bridge: machineTunnelBridge({ client, machine }),
    });
  })
).pipe(Layer.provide(machineClientLayer));
