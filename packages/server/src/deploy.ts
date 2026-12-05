import { randomUUID } from "node:crypto";
import { join } from "node:path";

import { Context, Effect, Exit, Layer } from "effect";
import type { HttpClient } from "effect/http";
import type { ChildProcessSpawner } from "effect/process/ChildProcessSpawner";
import type { SchemaError } from "effect/Schema";
import type { SqlError } from "effect/sql/SqlError";
import type { WorkflowEngine } from "effect/workflow/WorkflowEngine";

import { DeployFailure, MergeRejected } from "./api";
import type { DeploymentResponse } from "./api";
import {
  openDeploymentHost,
  hostService,
  DeploymentHost,
} from "./deployment-host";
import type { HostService } from "./deployment-host";
import { DeploymentStore, openDeploymentStore } from "./deployment-store";
import type { StoreService } from "./deployment-store";
import { CompositionFailure } from "./deployment/composition";
import type { Composition } from "./deployment/composition";
import { DeploymentCreate } from "./deployment/create";
import type {
  DeploymentCreateService,
  StaticDeploymentTarget,
} from "./deployment/create";
import {
  DeploymentStartupError,
  failureStage,
  startup,
} from "./deployment/failures";
import { statusRows } from "./deployment/listing";
import { mergeDecision } from "./deployment/merge-rules";
import type { Deployment, NewDeployment } from "./deployment/record";
import {
  destroyDeployment,
  deployFailureOf,
  deploymentResources,
  Engines,
  enginesLayer as resourceEnginesLayer,
} from "./deployment/resources";
import type { EnginesService } from "./deployment/resources";
import { specificationOf, withDefaultIntent } from "./deployment/specification";
import type { DeploymentSpecification } from "./deployment/specification";
import type { EngineError } from "./engine/engine";
import { Git, gitFailureFor, openGit } from "./git-source";
import type { GitService } from "./git-source";
import {
  InstanceDirectory,
  instanceDirectoryLayer,
} from "./instance-directory";
import type { InstanceDirectoryService } from "./instance-directory";
import { packagedToolsDirectory } from "./packaged-tools";
import { Publications, PublishFailure } from "./tunnel-server";
import type { PublicationsService } from "./tunnel-server";

export type DeploymentOperationFailure =
  | DeployFailure
  | EngineError
  | SchemaError
  | SqlError;

const publicResponse = (
  input: NewDeployment,
  url: string,
  composition?: Composition
): typeof DeploymentResponse.Type => ({
  deploymentId: input.deploymentId,
  repositoryId: input.repositoryId,
  commit: input.commit,
  parentDeploymentId: input.parentDeploymentId,
  secondParentDeploymentId: input.secondParentDeploymentId,
  url,
  composition,
});

const startupError = () =>
  new DeploymentStartupError({
    message: "Deployment state could not be opened",
  });

const compositionFailure = (
  error: CompositionFailure | SchemaError | SqlError
) =>
  error instanceof CompositionFailure
    ? new DeployFailure({
        stage: "config",
        message: `config: ${error.message}`,
      })
    : error;

const storeLayer = Layer.effect(
  DeploymentStore,
  Effect.flatMap(InstanceDirectory, (instance) =>
    openDeploymentStore(join(instance.directory, "deployments.sqlite")).pipe(
      Effect.mapError(() => startupError())
    )
  )
);

const hostLayer = Layer.effect(
  DeploymentHost,
  Effect.gen(function* () {
    const store = yield* DeploymentStore;
    const instance = yield* InstanceDirectory;
    const storedPort = yield* store.appPort.pipe(
      Effect.mapError(() => startupError())
    );
    const toolsDirectory = yield* startup(
      async () => await packagedToolsDirectory()
    );
    const opened = yield* Effect.acquireRelease(
      startup(
        async () =>
          await openDeploymentHost({
            toolsDirectory,
            instanceDirectory: instance.directory,
            proxyPort: storedPort,
          })
      ),
      (host) =>
        Effect.promise(async () => {
          await host.close();
        })
    );
    if (storedPort !== undefined && storedPort !== opened.proxyPort) {
      return yield* new DeploymentStartupError({
        message:
          "The saved app port is occupied; deployment URLs were not changed",
      });
    }
    return hostService(opened);
  })
);

const gitLayer = Layer.effect(
  Git,
  Effect.flatMap(InstanceDirectory, (instance) =>
    openGit({
      repositories: instance.repositories,
      worktrees: instance.worktrees,
    }).pipe(Effect.mapError(() => startupError()))
  )
);

export const instanceServicesLayer = (
  name: string
): Layer.Layer<
  | StoreService
  | HostService
  | GitService
  | EnginesService
  | InstanceDirectoryService,
  DeploymentStartupError,
  ChildProcessSpawner | HttpClient.HttpClient
> => {
  const directory = instanceDirectoryLayer(name);
  const stores = storeLayer.pipe(Layer.provide(directory));
  const hosts = hostLayer.pipe(Layer.provide(stores), Layer.provide(directory));
  const gits = gitLayer.pipe(Layer.provide(directory));
  const engines = resourceEnginesLayer.pipe(
    Layer.provide(gits),
    Layer.provide(hosts),
    Layer.provide(stores),
    Layer.provide(directory)
  );
  return Layer.mergeAll(directory, stores, hosts, gits, engines);
};

export interface DeploymentsService {
  readonly deploy: (input: {
    readonly source: string;
    readonly commit: string;
    readonly service?: string | undefined;
  }) => Effect.Effect<
    typeof DeploymentResponse.Type,
    DeploymentOperationFailure,
    WorkflowEngine | ChildProcessSpawner
  >;
  readonly merge: (
    firstDeploymentId: string,
    secondDeploymentId: string
  ) => Effect.Effect<
    typeof DeploymentResponse.Type,
    MergeRejected | DeploymentOperationFailure,
    WorkflowEngine | ChildProcessSpawner
  >;
  readonly statuses: Effect.Effect<
    ReturnType<typeof statusRows>,
    DeployFailure | SchemaError | SqlError,
    ChildProcessSpawner
  >;
  readonly publish: (
    deploymentId: string,
    shareToken?: string
  ) => Effect.Effect<
    { readonly url: string },
    DeploymentOperationFailure,
    ChildProcessSpawner
  >;
  readonly unpublish: (
    deploymentId: string
  ) => Effect.Effect<
    { readonly unpublished: boolean },
    DeploymentOperationFailure,
    ChildProcessSpawner
  >;
  readonly rename: (
    deploymentId: string,
    displayName: string
  ) => Effect.Effect<boolean, DeploymentStartupError>;
  readonly remove: (
    deploymentId: string
  ) => Effect.Effect<
    boolean,
    DeploymentOperationFailure,
    WorkflowEngine | ChildProcessSpawner
  >;
  readonly removeService: (
    serviceId: string
  ) => Effect.Effect<void, DeploymentOperationFailure>;
  readonly apps: StoreService["listApps"];
  readonly services: StoreService["listServices"];
}

export const Deployments = Context.Service<DeploymentsService>(
  "devver/server/Deployments"
);

const storageFailure = () =>
  new DeployFailure({
    stage: "server",
    message: "server: deployment records could not be read",
  });

const unreadableStartup = (message: string) =>
  new DeploymentStartupError({ message });

export const deploymentsLayer: Layer.Layer<
  DeploymentsService,
  DeploymentStartupError,
  | StoreService
  | HostService
  | GitService
  | EnginesService
  | DeploymentCreateService
  | InstanceDirectoryService
  | ChildProcessSpawner
  | WorkflowEngine
  | PublicationsService
> = Layer.effect(
  Deployments,
  Effect.gen(function* () {
    const instance = yield* InstanceDirectory;
    const store = yield* DeploymentStore;
    const git = yield* Git;
    const host = yield* DeploymentHost;
    const engines = yield* Engines;
    const durable = yield* DeploymentCreate;
    const publications = yield* Publications;
    const stopDaemon = (deploymentId: string) => host.withdraw(deploymentId);
    const destroy = destroyDeployment({ engines, git, host });
    const appPort = yield* store.appPort.pipe(
      Effect.mapError(() => startupError())
    );

    const targetOf = (
      input:
        | NewDeployment
        | Pick<
            Deployment,
            "deploymentId" | "repositoryId" | "commit" | "source"
          >
    ): StaticDeploymentTarget => ({
      deploymentId: input.deploymentId,
      repositoryId: input.repositoryId,
      commit: input.commit,
      originKind: input.source === null ? "repository" : "checkout",
      originPath:
        input.source ??
        join(instance.repositories, `${input.repositoryId}.git`),
    });

    const activateLive = (deployment: Deployment) =>
      Effect.scoped(
        Effect.flatMap(
          engines
            .for(deployment.deploymentId)
            .pipe(Effect.mapError(deployFailureOf)),
          (engine) =>
            engine
              .apply({
                resources: deploymentResources(targetOf(deployment)),
              })
              .pipe(Effect.mapError(deployFailureOf))
        )
      ).pipe(
        Effect.onExit((exit) =>
          Exit.isSuccess(exit)
            ? Effect.void
            : Effect.ignore(publications.unpublish(deployment.deploymentId))
        )
      );

    const restoreLive = (deployment: Deployment) =>
      Effect.gen(function* () {
        const exit = yield* Effect.exit(activateLive(deployment));
        yield* Effect.orDie(
          Exit.isSuccess(exit)
            ? store.markReady(deployment.deploymentId)
            : store.markDegraded(deployment.deploymentId, failureStage(exit))
        );
        yield* engines.restored(deployment.deploymentId, Exit.isSuccess(exit));
      });

    const createDeployment = (
      input: NewDeployment,
      specification?: DeploymentSpecification
    ) => {
      const target = targetOf(input);
      const { deploymentId, repositoryId, worktree } = input;
      let recorded = false;
      return Effect.gen(function* () {
        yield* store.record(input);
        recorded = true;
        if (specification !== undefined) {
          yield* store.recordSpecification(deploymentId, specification);
        }
        const finished = yield* durable.create(target);
        return publicResponse(
          input,
          finished.url,
          yield* store.readComposition(deploymentId)
        );
      }).pipe(
        Effect.onExit((exit) =>
          Exit.isSuccess(exit) || !recorded
            ? Effect.void
            : Effect.gen(function* () {
                yield* durable.interrupt(target);
                yield* Effect.ignore(publications.unpublish(deploymentId));
                yield* store
                  .beginRemoval(deploymentId)
                  .pipe(Effect.mapError(compositionFailure));
                yield* destroy({
                  deploymentId,
                  repositoryId,
                  worktree,
                });
                yield* store
                  .finishRemoval(deploymentId)
                  .pipe(Effect.mapError(compositionFailure));
              }).pipe(
                Effect.onExit(() =>
                  store
                    .markFailed(deploymentId, failureStage(exit))
                    .pipe(Effect.ignore)
                )
              )
        )
      );
    };

    const deploy = (input: {
      readonly source: string;
      readonly commit: string;
      readonly service?: string | undefined;
    }) =>
      Effect.gen(function* () {
        const deploymentId = randomUUID();
        const source = yield* git
          .verifiedSource(input.source, input.commit)
          .pipe(Effect.mapError(gitFailureFor("source")));
        const committed = yield* git
          .committedFile(
            source.repositoryId,
            input.commit,
            ".devver.yaml",
            source.path
          )
          .pipe(Effect.mapError(gitFailureFor("config")));
        const parsed = specificationOf(committed, input.service);
        if (parsed instanceof DeployFailure) {
          return yield* parsed;
        }
        const specification = withDefaultIntent(parsed);
        const selector = specification.intent?.selector ?? "default";
        const worktree = join(instance.worktrees, deploymentId);
        const { deployments, unreadable } = yield* Effect.orDie(store.list);
        if (unreadable > 0) {
          return yield* storageFailure();
        }
        const parentDeploymentId = yield* git
          .firstParentDeployment(
            source.path,
            input.commit,
            deployments.filter(
              (entry) =>
                entry.repositoryId === source.repositoryId &&
                (entry.serviceSelector ?? "default") === selector &&
                entry.status === "ready"
            )
          )
          .pipe(Effect.mapError(gitFailureFor("git")));
        const record: NewDeployment = {
          deploymentId,
          repositoryId: source.repositoryId,
          commit: input.commit,
          parentDeploymentId,
          secondParentDeploymentId: null,
          worktree,
          source: source.path,
          lifecycle: "workflow",
          serviceSelector: selector,
        };
        return yield* createDeployment(record, specification);
      });

    const merge = (firstDeploymentId: string, secondDeploymentId: string) =>
      Effect.gen(function* () {
        const sameDeployment = firstDeploymentId === secondDeploymentId;
        const first = sameDeployment
          ? undefined
          : yield* store.read(firstDeploymentId);
        const second = sameDeployment
          ? undefined
          : yield* store.read(secondDeploymentId);
        const decision = mergeDecision(
          {
            id: firstDeploymentId,
            source: first,
          },
          {
            id: secondDeploymentId,
            source: second,
          }
        );
        if (!decision.admitted) {
          return yield* new MergeRejected({ message: decision.message });
        }
        const commit = yield* git
          .mergeCommits({
            repositoryId: decision.repositoryId,
            first: decision.firstCommit,
            second: decision.secondCommit,
          })
          .pipe(Effect.mapError(gitFailureFor("git")));
        const parsed = specificationOf(
          yield* git
            .committedFile(decision.repositoryId, commit, ".devver.yaml")
            .pipe(Effect.mapError(gitFailureFor("config"))),
          first?.serviceSelector
        );
        if (parsed instanceof DeployFailure) {
          return yield* parsed;
        }
        const specification = withDefaultIntent(parsed);
        const deploymentId = randomUUID();
        const record: NewDeployment = {
          deploymentId,
          repositoryId: decision.repositoryId,
          commit,
          parentDeploymentId: firstDeploymentId,
          secondParentDeploymentId: secondDeploymentId,
          worktree: join(instance.worktrees, deploymentId),
          source: null,
          lifecycle: "workflow",
          serviceSelector: specification.intent?.selector ?? "default",
        };
        return yield* createDeployment(record, specification);
      });

    const statuses = Effect.gen(function* () {
      const { deployments, unreadable } = yield* store.list;
      if (unreadable !== 0) {
        return yield* storageFailure();
      }
      const subjects = yield* git.subjectsOf(deployments);
      return yield* Effect.forEach(
        statusRows(deployments, subjects, host.url, publications.publicUrl),
        (row) =>
          Effect.gen(function* () {
            const composition = yield* store.readComposition(row.deploymentId);
            return composition === undefined
              ? row
              : {
                  ...row,
                  appId: composition.appId,
                  appName: composition.appName,
                  serviceId: composition.serviceId,
                  serviceName: composition.serviceName,
                  dependencies: composition.pins,
                };
          })
      );
    });

    const remove = (deploymentId: string) =>
      Effect.gen(function* () {
        const deployment = yield* store.read(deploymentId);
        if (deployment === undefined) {
          return false;
        }
        yield* store
          .beginRemoval(deploymentId)
          .pipe(Effect.mapError(compositionFailure));
        yield* Effect.ignore(publications.unpublish(deploymentId));
        if (deployment.lifecycle === "workflow") {
          yield* durable.interrupt(targetOf(deployment));
        }
        yield* destroy(deployment);
        yield* store
          .finishRemoval(deploymentId)
          .pipe(Effect.mapError(compositionFailure));
        return true;
      });

    const reconcile = Effect.gen(function* () {
      const pendingRemovals = yield* store.pendingRemovals;
      for (const deployment of pendingRemovals) {
        if (deployment.lifecycle === "workflow") {
          yield* durable.interrupt(targetOf(deployment));
        }
        yield* destroy(deployment);
        yield* store.finishRemoval(deployment.deploymentId);
      }
      const { deployments, unreadable } = yield* Effect.orDie(store.list);
      if (unreadable > 0) {
        return yield* unreadableStartup(
          "Deployment records hold entries this server cannot read; they were not replaced"
        );
      }
      const remaining = new Map(
        yield* Effect.forEach(deployments, (deployment) =>
          Effect.gen(function* () {
            const composition = yield* store.readComposition(
              deployment.deploymentId
            );
            return [
              deployment.deploymentId,
              { deployment, pins: composition?.pins ?? [] },
            ] as const;
          })
        )
      );
      const ordered: Deployment[] = [];
      while (remaining.size > 0) {
        const ready = [...remaining.values()].filter((entry) =>
          entry.pins.every((pin) => !remaining.has(pin.deploymentId))
        );
        if (ready.length === 0) {
          return yield* unreadableStartup(
            "Deployment dependencies contain a cycle; nothing was retargeted"
          );
        }
        for (const entry of ready) {
          ordered.push(entry.deployment);
          remaining.delete(entry.deployment.deploymentId);
        }
      }
      for (const deployment of ordered) {
        if (deployment.status === "ready") {
          yield* stopDaemon(deployment.deploymentId);
          yield* restoreLive(deployment);
        }
      }
      for (const deployment of ordered) {
        const { deploymentId, status } = deployment;
        if (status === "failed" || status === "degraded") {
          continue;
        }
        if (status === "preparing") {
          if (deployment.lifecycle !== "workflow") {
            yield* stopDaemon(deploymentId);
            yield* Effect.orDie(store.markDegraded(deploymentId, "server"));
            continue;
          }
          yield* Effect.exit(createDeployment(deployment));
          const resumed = yield* store.read(deploymentId);
          if (resumed?.status === "preparing") {
            yield* restoreLive(deployment);
          }
          continue;
        }
      }
      return undefined;
    });
    yield* Effect.uninterruptible(reconcile);
    if (appPort === undefined) {
      yield* store
        .setAppPort(host.proxyPort)
        .pipe(Effect.mapError(() => startupError()));
    }
    return {
      deploy,
      merge,
      statuses,
      publish: (deploymentId: string, shareToken?: string) =>
        publications.publish(deploymentId, shareToken).pipe(
          Effect.mapError((error): DeploymentOperationFailure =>
            error instanceof PublishFailure
              ? new DeployFailure({
                  stage: "server",
                  message: `publish: ${error.message}`,
                })
              : new DeployFailure({
                  stage: "server",
                  message: "server: the deployment could not be published",
                })
          ),
          Effect.map((url) => ({ url }))
        ),
      unpublish: (deploymentId: string) =>
        publications.unpublish(deploymentId).pipe(
          Effect.mapError((error): DeploymentOperationFailure =>
            error instanceof PublishFailure
              ? new DeployFailure({
                  stage: "server",
                  message: `unpublish: ${error.message}`,
                })
              : new DeployFailure({
                  stage: "server",
                  message: "server: the deployment could not be unpublished",
                })
          ),
          Effect.map(() => ({ unpublished: true }))
        ),
      remove,
      removeService: (serviceId: string) =>
        store
          .removeService(serviceId)
          .pipe(Effect.mapError(compositionFailure)),
      apps: store.listApps,
      services: store.listServices,
      rename: (deploymentId: string, displayName: string) =>
        store
          .rename(deploymentId, displayName)
          .pipe(Effect.mapError(() => startupError())),
    };
  }).pipe(
    Effect.mapError((error): DeploymentStartupError =>
      error instanceof DeploymentStartupError ? error : startupError()
    )
  )
);
