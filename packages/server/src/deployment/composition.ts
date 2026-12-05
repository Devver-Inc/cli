import { Data, Schema } from "effect";

export const CompositionNameSchema = Schema.String.check(
  Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/u)
);

const DeploymentId = Schema.String.check(Schema.isUUID(4));
const forbiddenEnvironment = new Set([
  "HOST",
  "HOSTNAME",
  "PORT",
  "NODE_OPTIONS",
  "NODE_PATH",
  "LD_PRELOAD",
  "LD_LIBRARY_PATH",
  "DYLD_INSERT_LIBRARIES",
  "DYLD_LIBRARY_PATH",
  "BASH_ENV",
  "ENV",
  "SHELLOPTS",
  "BASHOPTS",
  "PATH",
  "COMSPEC",
  "PATHEXT",
  "IFS",
  "CDPATH",
  "GLOBIGNORE",
]);

export const CompositionEnvironmentSchema = Schema.String.check(
  Schema.isPattern(/^[A-Za-z_][A-Za-z0-9_]*$/u),
  Schema.makeFilter(
    (key) =>
      !forbiddenEnvironment.has(key.toUpperCase()) &&
      !key.toUpperCase().startsWith("LD_") &&
      !key.toUpperCase().startsWith("NODE_") &&
      !key.toUpperCase().startsWith("BUN_") &&
      !key.toUpperCase().startsWith("DYLD_") &&
      !key.toUpperCase().startsWith("BASH_FUNC_")
  )
);

const Binding = Schema.Struct({
  service: CompositionNameSchema,
  output: Schema.Literal("url"),
  deploymentId: Schema.optional(DeploymentId),
});
const BindingMap = Schema.Record(Schema.String, Binding).check(
  Schema.makeFilter((bindings) =>
    Object.keys(bindings).every(Schema.is(CompositionEnvironmentSchema))
  )
);
const ResolvedBindingMap = Schema.Record(Schema.String, Schema.String).check(
  Schema.makeFilter((bindings) =>
    Object.keys(bindings).every(Schema.is(CompositionEnvironmentSchema))
  )
);

export const CompositionIntentSchema = Schema.Struct({
  service: CompositionNameSchema,
  app: Schema.optional(CompositionNameSchema),
  root: Schema.String.check(Schema.isNonEmpty()),
  selector: Schema.String.check(Schema.isNonEmpty()),
  depends_on: Schema.Array(
    Schema.Struct({
      service: CompositionNameSchema,
      deploymentId: Schema.optional(DeploymentId),
    })
  ),
  bindings: Schema.Struct({
    build: BindingMap,
    runtime: BindingMap,
  }),
});

export type CompositionIntent = typeof CompositionIntentSchema.Type;

export const CompositionSchema = Schema.Struct({
  appId: DeploymentId,
  appName: CompositionNameSchema,
  serviceId: DeploymentId,
  serviceName: CompositionNameSchema,
  root: Schema.String.check(Schema.isNonEmpty()),
  selector: Schema.String.check(Schema.isNonEmpty()),
  pins: Schema.Array(
    Schema.Struct({
      service: CompositionNameSchema,
      deploymentId: DeploymentId,
    })
  ),
  build: ResolvedBindingMap,
  runtime: ResolvedBindingMap,
});

export type Composition = typeof CompositionSchema.Type;

export class CompositionFailure extends Data.TaggedError("CompositionFailure")<{
  message: string;
}> {}
