import { Effect, Schema } from "effect";

import {
  CompositionNameSchema,
  CompositionSchema,
} from "../../../../server/config";
import { ApiClient } from "./client";

const DeploymentId = Schema.String.check(Schema.isUUID(4));
const Commit = Schema.String.check(Schema.isPattern(/^[0-9a-f]{40}$/u));

export const LocalDeploymentRequestSchema = Schema.Struct({
  source: Schema.String.check(Schema.isMinLength(1)),
  commit: Commit,
  service: Schema.optional(CompositionNameSchema),
});

export const LocalDeploymentSchema = Schema.Struct({
  deploymentId: DeploymentId,
  repositoryId: Schema.String,
  commit: Commit,
  parentDeploymentId: Schema.NullOr(DeploymentId),
  secondParentDeploymentId: Schema.optional(Schema.NullOr(DeploymentId)),
  url: Schema.String,
  composition: Schema.optional(CompositionSchema),
});

const LocalDeploymentStatuses = Schema.Array(
  Schema.Struct({
    deploymentId: DeploymentId,
    repositoryId: Schema.optional(
      Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/u))
    ),
    commit: Schema.optional(Commit),
    commitSubject: Schema.optional(Schema.NullOr(Schema.String)),
    createdAt: Schema.optional(Schema.String),
    parentDeploymentId: Schema.optional(Schema.NullOr(DeploymentId)),
    secondParentDeploymentId: Schema.optional(Schema.NullOr(DeploymentId)),
    displayName: Schema.optional(Schema.NullOr(Schema.String)),
    appName: Schema.optional(Schema.String),
    serviceName: Schema.optional(Schema.String),
    appId: Schema.optional(DeploymentId),
    serviceId: Schema.optional(DeploymentId),
    dependencies: Schema.optional(
      Schema.Array(
        Schema.Struct({
          service: Schema.String,
          deploymentId: DeploymentId,
        })
      )
    ),
    status: Schema.Literals(["preparing", "ready", "failed", "degraded"]),
    stage: Schema.NullOr(
      Schema.Literals([
        "server",
        "source",
        "git",
        "config",
        "process",
        "readiness",
      ])
    ),
    url: Schema.optional(Schema.NullOr(Schema.String)),
    publicUrl: Schema.optional(Schema.NullOr(Schema.String)),
  })
);

export type LocalDeploymentStatus =
  (typeof LocalDeploymentStatuses.Type)[number];

export const listLocalDeployments = Effect.gen(function* () {
  const api = yield* ApiClient;
  return yield* api.get("/deployments", LocalDeploymentStatuses);
});

export const listLocalApps = Effect.gen(function* () {
  const api = yield* ApiClient;
  return yield* api.get(
    "/apps",
    Schema.Array(
      Schema.Struct({ appId: DeploymentId, appName: CompositionNameSchema })
    )
  );
});

export const listLocalServices = Effect.gen(function* () {
  const api = yield* ApiClient;
  return yield* api.get(
    "/services",
    Schema.Array(
      Schema.Struct({
        serviceId: DeploymentId,
        appId: DeploymentId,
        serviceName: CompositionNameSchema,
      })
    )
  );
});

const RenameResponse = Schema.Struct({ displayName: Schema.String });

const RemovalResponse = Schema.Struct({ removed: DeploymentId });

const PublishResponse = Schema.Struct({ url: Schema.String });

const UnpublishResponse = Schema.Struct({ unpublished: Schema.Boolean });

export const publishLocalDeployment = (
  deploymentId: string,
  shareToken?: string
) =>
  Effect.gen(function* () {
    const api = yield* ApiClient;
    return yield* api.post(
      `/deployments/${encodeURIComponent(deploymentId)}/public`,
      shareToken === undefined ? {} : { shareToken },
      PublishResponse
    );
  });

export const unpublishLocalDeployment = (deploymentId: string) =>
  Effect.gen(function* () {
    const api = yield* ApiClient;
    return yield* api.delete(
      `/deployments/${encodeURIComponent(deploymentId)}/public`,
      UnpublishResponse
    );
  });

export const removeLocalDeployment = (deploymentId: string) =>
  Effect.gen(function* () {
    const api = yield* ApiClient;
    return yield* api.delete(
      `/deployments/${encodeURIComponent(deploymentId)}`,
      RemovalResponse
    );
  });

export const removeLocalService = (serviceId: string) =>
  Effect.gen(function* () {
    const api = yield* ApiClient;
    return yield* api.delete(
      `/services/${encodeURIComponent(serviceId)}`,
      RemovalResponse
    );
  });

export const mergeLocalDeployments = (
  firstDeploymentId: string,
  secondDeploymentId: string
) =>
  Effect.gen(function* () {
    const api = yield* ApiClient;
    return yield* api.post(
      "/deployments/merge",
      { firstDeploymentId, secondDeploymentId },
      LocalDeploymentSchema
    );
  });

export const renameLocalDeployment = (
  deploymentId: string,
  displayName: string
) =>
  Effect.gen(function* () {
    const api = yield* ApiClient;
    return yield* api.put(
      `/deployments/${encodeURIComponent(deploymentId)}/name`,
      { displayName },
      RenameResponse
    );
  });

const encodeRequest = Schema.encodeUnknownSync(LocalDeploymentRequestSchema);

export const createLocalDeployment = (
  body: typeof LocalDeploymentRequestSchema.Type
) =>
  Effect.gen(function* () {
    const api = yield* ApiClient;
    return yield* api.post(
      "/deployments",
      encodeRequest(body),
      LocalDeploymentSchema
    );
  });
