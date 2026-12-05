import { join } from "node:path";

import { NodeCrypto } from "@effect/platform-node";
import {
  Cause,
  Context,
  Deferred,
  Effect,
  Exit,
  Fiber,
  Layer,
  Option,
  Schema,
} from "effect";
import { ClusterWorkflowEngine, SingleRunner } from "effect/cluster";
import type { ConfigError } from "effect/Config";
import { FetchHttpClient } from "effect/http";
import { Workflow } from "effect/workflow";
import type { WorkflowEngine } from "effect/workflow/WorkflowEngine";

import { DeployFailure } from "../api";
import { DeploymentHost } from "../deployment-host";
import type { HostService } from "../deployment-host";
import { DeploymentStore } from "../deployment-store";
import type { StoreService } from "../deployment-store";
import type { EngineError } from "../engine/engine";
import { InstanceDirectory } from "../instance-directory";
import type { InstanceDirectoryService } from "../instance-directory";
import { privateFile } from "../private-state";
import { sqliteClientLayer } from "../sqlite-driver";
import { DeploymentStartupError } from "./failures";
import { deployFailureOf, deploymentResources, Engines } from "./resources";
import type { EnginesService } from "./resources";

export const StaticDeploymentTargetSchema = Schema.Struct({
  deploymentId: Schema.String.check(Schema.isUUID(4)),
  repositoryId: Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/u)),
  commit: Schema.String.check(Schema.isPattern(/^[0-9a-f]{40}$/u)),
  originKind: Schema.Literals(["checkout", "repository"]),
  originPath: Schema.String.check(Schema.isNonEmpty()),
});

export type StaticDeploymentTarget = typeof StaticDeploymentTargetSchema.Type;

export const deploymentCreate = Workflow.make("StaticDeploymentCreate", {
  payload: StaticDeploymentTargetSchema,
  success: Schema.Struct({
    url: Schema.String.check(Schema.isNonEmpty()),
  }),
  error: DeployFailure,
  idempotencyKey: ({ deploymentId }) => deploymentId,
});

const WorkflowRuntime = (
  journalPath: string
): Layer.Layer<WorkflowEngine, ConfigError | DeploymentStartupError> =>
  ClusterWorkflowEngine.layer.pipe(
    Layer.provide(
      SingleRunner.layer({
        shardingConfig: {
          entityMessagePollInterval: 50,
          refreshAssignmentsInterval: 50,
        },
      })
    ),
    Layer.provide(
      sqliteClientLayer({
        filename: journalPath,
        disableWAL: true,
        busyTimeout: 0,
      }).pipe(
        Layer.catchTag("SqlError", () =>
          Layer.effectContext(
            Effect.fail(
              new DeploymentStartupError({
                message: "The durable deployment journal could not be opened",
              })
            )
          )
        )
      )
    ),
    Layer.provide(NodeCrypto.layer),
    Layer.provide(FetchHttpClient.layer)
  );

const engineFailure = (error: EngineError | DeployFailure): DeployFailure =>
  error instanceof DeployFailure ? error : deployFailureOf(error);

const storageFailure = () =>
  new DeployFailure({
    stage: "server",
    message: "server: the deployment status could not be recorded",
  });

const cancelledFailure = () =>
  new DeployFailure({
    stage: "server",
    message: "server: the deployment create was cancelled",
  });

export interface CreateGuard {
  readonly deploymentId: string;
  readonly cancel: Deferred.Deferred<undefined>;
  readonly stop: Deferred.Deferred<undefined>;
  phase: "registered" | "claimed" | "ended";
}

export interface DeploymentGuardsService {
  readonly register: (deploymentId: string) => Effect.Effect<CreateGuard>;
  readonly claim: (deploymentId: string) => Effect.Effect<CreateGuard>;
  readonly pending: (deploymentId: string) => CreateGuard | undefined;
  readonly answeredWithoutRun: (guard: CreateGuard) => Effect.Effect<void>;
  readonly ended: (guard: CreateGuard) => Effect.Effect<void>;
  readonly releaseAll: Effect.Effect<void>;
}

export const DeploymentGuards = Context.Service<DeploymentGuardsService>(
  "devver/server/DeploymentGuards"
);

export const deploymentGuardsLayer = Layer.effect(
  DeploymentGuards,
  Effect.gen(function* () {
    const active = new Map<string, CreateGuard>();
    const stopOf = (guard: CreateGuard): Effect.Effect<void> =>
      Effect.suspend(() => {
        if (guard.phase === "ended") {
          return Effect.void;
        }
        guard.phase = "ended";
        if (active.get(guard.deploymentId) === guard) {
          active.delete(guard.deploymentId);
        }
        return Effect.asVoid(Deferred.succeed(guard.stop, undefined));
      });
    const releaseAll = Effect.suspend(() => {
      const pending = [...active.values()];
      return Effect.forEach(pending, (guard) => stopOf(guard), {
        discard: true,
      }).pipe(
        Effect.andThen(
          Effect.forEach(
            pending,
            (guard) => Effect.asVoid(Deferred.succeed(guard.cancel, undefined)),
            {
              discard: true,
            }
          )
        )
      );
    });
    yield* Effect.addFinalizer(() => releaseAll);
    return {
      register: (deploymentId) =>
        Effect.suspend(() => {
          const guard = active.get(deploymentId);
          if (guard !== undefined) {
            return Effect.succeed(guard);
          }
          return Effect.map(
            Effect.all({
              cancel: Deferred.make<undefined>(),
              stop: Deferred.make<undefined>(),
            }),
            (deferred) => {
              const registered: CreateGuard = {
                deploymentId,
                phase: "registered",
                ...deferred,
              };
              active.set(deploymentId, registered);
              return registered;
            }
          );
        }),
      claim: (deploymentId) =>
        Effect.suspend(() => {
          const guard = active.get(deploymentId);
          if (guard === undefined) {
            return Effect.orDie(
              Effect.map(
                Effect.all({
                  cancel: Deferred.make<undefined>(),
                  stop: Deferred.make<undefined>(),
                }),
                (deferred) => {
                  const claimed: CreateGuard = {
                    deploymentId,
                    phase: "claimed",
                    ...deferred,
                  };
                  active.set(deploymentId, claimed);
                  return claimed;
                }
              )
            );
          }
          guard.phase = "claimed";
          return Effect.succeed(guard);
        }),
      pending: (deploymentId) => active.get(deploymentId),
      answeredWithoutRun: (guard) => stopOf(guard),
      ended: (guard) => stopOf(guard),
      releaseAll,
    };
  })
);

const cancellableBody = <A, E, R>(
  guard: CreateGuard,
  body: Effect.Effect<A, E, R>
): Effect.Effect<A, E | DeployFailure, R> =>
  Effect.gen(function* () {
    if (yield* Deferred.isDone(guard.cancel)) {
      return yield* cancelledFailure();
    }
    const cancelled = yield* Effect.forkChild(
      Effect.as(Deferred.await(guard.cancel), "cancelled" as const)
    );
    const fiber = yield* Effect.forkChild(body);
    const first = yield* Effect.raceFirst(
      Effect.as(Fiber.await(fiber), "body" as const),
      Effect.as(Fiber.await(cancelled), "cancelled" as const)
    );
    yield* Fiber.interrupt(cancelled);
    if (first === "cancelled") {
      yield* Fiber.interrupt(fiber);
      return yield* cancelledFailure();
    }
    const exit = yield* Fiber.await(fiber);
    return yield* Exit.match(exit, {
      onSuccess: Effect.succeed,
      onFailure: Effect.failCause,
    });
  });

const answeredWithoutRun = (exit: Exit.Exit<unknown, unknown>): boolean =>
  Exit.isSuccess(exit) ||
  (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause));

const createBody = (payload: StaticDeploymentTarget) =>
  Effect.gen(function* () {
    const guards = yield* DeploymentGuards;
    const engines = yield* Engines;
    const store = yield* DeploymentStore;
    const host = yield* DeploymentHost;
    const guard = yield* guards.claim(payload.deploymentId);
    const body = Effect.gen(function* () {
      yield* Effect.scoped(
        Effect.flatMap(engines.for(payload.deploymentId), (engine) =>
          Effect.gen(function* () {
            yield* engine
              .apply({ resources: deploymentResources(payload) })
              .pipe(Effect.mapError(engineFailure));
            yield* store
              .markReady(payload.deploymentId)
              .pipe(Effect.mapError(storageFailure));
          })
        )
      ).pipe(Effect.mapError(engineFailure));
      return { url: host.url(payload.deploymentId) };
    });
    return yield* cancellableBody(guard, body).pipe(
      Effect.onExit(() => guards.ended(guard))
    );
  });

export interface DeploymentCreateService {
  readonly create: (
    target: StaticDeploymentTarget
  ) => Effect.Effect<{ readonly url: string }, DeployFailure, WorkflowEngine>;
  readonly interrupt: (
    target: StaticDeploymentTarget
  ) => Effect.Effect<void, never, WorkflowEngine>;
}

/**
 * @effect-expect-leaking WorkflowEngine
 */
export const DeploymentCreate = Context.Service<DeploymentCreateService>(
  "devver/server/DeploymentCreate"
);

export const deploymentCreateLayer = Layer.effect(
  DeploymentCreate,
  Effect.gen(function* () {
    const guards = yield* DeploymentGuards;
    return {
      create: (target) =>
        Effect.flatMap(
          Effect.orDie(guards.register(target.deploymentId)),
          (guard) =>
            deploymentCreate
              .execute(target)
              .pipe(
                Effect.onExit((exit) =>
                  guards.pending(target.deploymentId) === guard &&
                  answeredWithoutRun(exit)
                    ? guards.answeredWithoutRun(guard)
                    : Effect.void
                )
              )
        ),
      interrupt: (target) =>
        Effect.gen(function* () {
          const executionId = yield* deploymentCreate.executionId(target);
          yield* deploymentCreate.interrupt(executionId);
          const recorded = yield* deploymentCreate.poll(executionId);
          if (Option.isSome(recorded)) {
            return;
          }
          const guard = yield* Effect.orDie(
            guards.register(target.deploymentId)
          );
          yield* Deferred.succeed(guard.cancel, undefined);
          yield* deploymentCreate.execute(target).pipe(
            Effect.onExit((exit) =>
              guards.pending(target.deploymentId) === guard &&
              answeredWithoutRun(exit)
                ? guards.answeredWithoutRun(guard)
                : Effect.void
            ),
            Effect.ignore
          );
          yield* Deferred.await(guard.stop);
        }),
    };
  })
).pipe(Layer.provide(deploymentGuardsLayer));

export const deploymentWorkflowLayer: Layer.Layer<
  WorkflowEngine,
  DeploymentStartupError | ConfigError,
  | EnginesService
  | StoreService
  | HostService
  | DeploymentGuardsService
  | InstanceDirectoryService
> = Layer.effectContext(
  Effect.gen(function* () {
    const instance = yield* InstanceDirectory;
    const journalPath = join(instance.directory, "workflow.sqlite");
    yield* Effect.tryPromise({
      try: async () => {
        await privateFile(journalPath);
      },
      catch: () =>
        new DeploymentStartupError({
          message: "The durable deployment journal must be owner-only",
        }),
    });
    const registered = deploymentCreate
      .toLayer(createBody)
      .pipe(Layer.provide(FetchHttpClient.layer));
    return yield* Layer.build(
      registered.pipe(Layer.provideMerge(WorkflowRuntime(journalPath)))
    );
  })
);
