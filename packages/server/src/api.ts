import { Schema } from "effect";
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiSchema,
} from "effect/http-api";

import {
  CompositionNameSchema,
  CompositionSchema,
} from "./deployment/composition";
import { DeployStageSchema } from "./deployment/record";

export const CONTROL_PROTOCOL_VERSION = 1;

export const API_PATH = "/api/v1";

const DeploymentId = Schema.String.check(Schema.isUUID(4));
const Commit = Schema.String.check(Schema.isPattern(/^[0-9a-f]{40}$/u));

export const DisplayName = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(80),
  // oxlint-disable-next-line no-control-regex -- Reject terminal escape and C0/C1 controls in persisted names.
  Schema.isPattern(/^[^\u0000-\u001F\u007F-\u009F]+$/u),
  Schema.isTrimmed()
);

export const DeployRequest = Schema.Struct({
  source: Schema.String.check(Schema.isNonEmpty()),
  commit: Commit,
  service: Schema.optional(CompositionNameSchema),
});

export const MergeRequest = Schema.Struct({
  firstDeploymentId: DeploymentId,
  secondDeploymentId: DeploymentId,
});

export const DeploymentResponse = Schema.Struct({
  deploymentId: DeploymentId,
  repositoryId: Schema.String,
  commit: Commit,
  parentDeploymentId: Schema.NullOr(DeploymentId),
  secondParentDeploymentId: Schema.NullOr(DeploymentId),
  url: Schema.String,
  composition: Schema.optional(CompositionSchema),
});

export const DeploymentStatuses = Schema.Array(
  Schema.Struct({
    deploymentId: DeploymentId,
    repositoryId: Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/u)),
    commit: Commit,
    commitSubject: Schema.NullOr(Schema.String),
    createdAt: Schema.String,
    parentDeploymentId: Schema.NullOr(DeploymentId),
    secondParentDeploymentId: Schema.NullOr(DeploymentId),
    displayName: Schema.NullOr(DisplayName),
    status: Schema.Literals(["preparing", "ready", "failed", "degraded"]),
    stage: Schema.NullOr(DeployStageSchema),
    url: Schema.NullOr(Schema.String),
    publicUrl: Schema.NullOr(Schema.String),
    appId: Schema.optional(DeploymentId),
    appName: Schema.optional(CompositionNameSchema),
    serviceId: Schema.optional(DeploymentId),
    serviceName: Schema.optional(CompositionNameSchema),
    dependencies: Schema.optional(
      Schema.Array(
        Schema.Struct({
          service: CompositionNameSchema,
          deploymentId: DeploymentId,
        })
      )
    ),
  })
);

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.Error builds the error class at this contract boundary; it is not a throw.
export class DeployFailure extends Schema.Error<
  DeployFailure,
  { readonly brand: unique symbol }
>("DeployFailure")(
  {
    _tag: Schema.tag("DeployFailure"),
    stage: DeployStageSchema,
    message: Schema.String,
  },
  { httpApiStatus: 500 }
) {}

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.Error declares a typed HTTP error.
export class DeploymentNotFound extends Schema.Error<
  DeploymentNotFound,
  { readonly brand: unique symbol }
>("DeploymentNotFound")(
  { _tag: Schema.tag("DeploymentNotFound"), message: Schema.String },
  { httpApiStatus: 404 }
) {}

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.Error declares a typed HTTP error.
export class MergeRejected extends Schema.Error<
  MergeRejected,
  { readonly brand: unique symbol }
>("MergeRejected")(
  { _tag: Schema.tag("MergeRejected"), message: Schema.String },
  { httpApiStatus: 400 }
) {}

export const IdentityResponse = Schema.Struct({
  instanceId: Schema.String,
  name: Schema.String,
  serverVersion: Schema.String,
  controlProtocolVersion: Schema.Literal(CONTROL_PROTOCOL_VERSION),
});

export const api = HttpApi.make("DevverControl")
  .add(
    HttpApiGroup.make("instance")
      .add(
        HttpApiEndpoint.get("identity", "/identity", {
          success: HttpApiSchema.WithHeaders(IdentityResponse, {
            "cache-control": Schema.Literal("no-store"),
          }),
        })
      )
      .prefix(API_PATH)
  )
  .add(
    HttpApiGroup.make("deployments")
      .add(
        HttpApiEndpoint.post("create", "/deployments", {
          payload: DeployRequest,
          success: DeploymentResponse,
          error: DeployFailure,
        })
      )
      .add(
        HttpApiEndpoint.post("merge", "/deployments/merge", {
          payload: MergeRequest,
          success: DeploymentResponse,
          error: [MergeRejected, DeployFailure],
        })
      )
      .add(
        HttpApiEndpoint.put("rename", "/deployments/:deploymentId/name", {
          params: Schema.Struct({ deploymentId: DeploymentId }),
          payload: Schema.Struct({ displayName: DisplayName }),
          success: Schema.Struct({ displayName: DisplayName }),
          error: [DeploymentNotFound, DeployFailure],
        })
      )
      .add(
        HttpApiEndpoint.delete("remove", "/deployments/:deploymentId", {
          params: Schema.Struct({ deploymentId: DeploymentId }),
          success: Schema.Struct({ removed: DeploymentId }),
          error: [DeploymentNotFound, DeployFailure],
        })
      )
      .add(
        HttpApiEndpoint.delete("removeService", "/services/:serviceId", {
          params: Schema.Struct({ serviceId: DeploymentId }),
          success: Schema.Struct({ removed: DeploymentId }),
          error: DeployFailure,
        })
      )
      .add(
        HttpApiEndpoint.get("apps", "/apps", {
          success: Schema.Array(
            Schema.Struct({
              appId: DeploymentId,
              appName: CompositionNameSchema,
              repositoryId: Schema.NullOr(Schema.String),
            })
          ),
          error: DeployFailure,
        })
      )
      .add(
        HttpApiEndpoint.get("services", "/services", {
          success: Schema.Array(
            Schema.Struct({
              serviceId: DeploymentId,
              appId: DeploymentId,
              serviceName: CompositionNameSchema,
              repositoryId: Schema.String,
              selector: Schema.String,
            })
          ),
          error: DeployFailure,
        })
      )
      .add(
        HttpApiEndpoint.post("publish", "/deployments/:deploymentId/public", {
          params: Schema.Struct({ deploymentId: DeploymentId }),
          payload: Schema.Struct({
            shareToken: Schema.optional(Schema.String),
          }),
          success: Schema.Struct({ url: Schema.String }),
          error: [DeploymentNotFound, DeployFailure],
        })
      )
      .add(
        HttpApiEndpoint.delete(
          "unpublish",
          "/deployments/:deploymentId/public",
          {
            params: Schema.Struct({ deploymentId: DeploymentId }),
            success: Schema.Struct({ unpublished: Schema.Boolean }),
            error: [DeploymentNotFound, DeployFailure],
          }
        )
      )
      .add(
        HttpApiEndpoint.get("list", "/deployments", {
          success: HttpApiSchema.WithHeaders(DeploymentStatuses, {
            "cache-control": Schema.Literal("no-store"),
          }),
          error: DeployFailure,
        })
      )
      .prefix(API_PATH)
  );
