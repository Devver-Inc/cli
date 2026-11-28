import { Schema } from "effect";
import { load } from "js-yaml";

import {
  CompositionIntentSchema,
  CompositionNameSchema,
} from "../deployment/composition";

const MAX_CONFIG_BYTES = 65_536;

export const DevverFileSchema = Schema.Record(Schema.String, Schema.Unknown);

export type DevverFile = typeof DevverFileSchema.Type;

export const CommandSchema = Schema.String.pipe(
  Schema.check(
    Schema.isNonEmpty(),
    Schema.isTrimmed(),
    Schema.isPattern(/\S/u),
    Schema.isPattern(/^[^"'`$;&|<>(){}\\\r\n]+$/u)
  )
);
export const RunCommandSchema = Schema.String.pipe(
  Schema.check(
    Schema.isNonEmpty(),
    Schema.isTrimmed(),
    Schema.isPattern(/\S/u),
    Schema.isPattern(/^(?:[^"'`$;&|<>(){}\\\r\n]|\$\{PORT\})+$/u)
  )
);

export const ServiceRootSchema = Schema.String.check(
  Schema.isNonEmpty(),
  Schema.makeFilter(
    (root) =>
      !root.startsWith("/") &&
      !root.includes("\\") &&
      !root.includes(":") &&
      root.split("/").every((part) => part !== "..")
  )
);

export const ProcessSecretsSchema = Schema.Struct({
  provider: Schema.Literal("fnox"),
  config: ServiceRootSchema,
});

export const ProcessRecipeSchema = Schema.Struct({
  install: Schema.optional(CommandSchema),
  build: Schema.optional(CommandSchema),
  run: RunCommandSchema,
  secrets: Schema.optional(ProcessSecretsSchema),
});

export type ProcessRecipe = typeof ProcessRecipeSchema.Type;

const DependencySchema = Schema.Union([
  CompositionNameSchema,
  CompositionIntentSchema.fields.depends_on.value,
]);
const BindingsSchema = Schema.Struct({
  build: Schema.optional(CompositionIntentSchema.fields.bindings.fields.build),
  runtime: Schema.optional(
    CompositionIntentSchema.fields.bindings.fields.runtime
  ),
});
const metadata = {
  root: Schema.optional(ServiceRootSchema),
  depends_on: Schema.optional(Schema.Array(DependencySchema)),
  bindings: Schema.optional(BindingsSchema),
};
const staticSection = Schema.Struct({
  directory: Schema.optional(Schema.String.check(Schema.isNonEmpty())),
});
const workloadFields = {
  static: Schema.optional(staticSection),
  process: Schema.optional(ProcessRecipeSchema),
};
const serviceEntry = Schema.Struct({ ...metadata, ...workloadFields }).check(
  Schema.makeFilter(
    (entry) => (entry.static === undefined) !== (entry.process === undefined)
  )
);
const singleService = Schema.Struct({
  app: Schema.optional(CompositionNameSchema),
  service: Schema.optional(CompositionNameSchema),
  ...metadata,
  ...workloadFields,
}).check(
  Schema.makeFilter(
    (entry) => (entry.static === undefined) !== (entry.process === undefined)
  )
);

export const LocalConfigFileSchema = Schema.Union([
  singleService,
  Schema.Struct({
    app: Schema.optional(CompositionNameSchema),
    services: Schema.Record(CompositionNameSchema, serviceEntry).check(
      Schema.makeFilter((services) => Object.keys(services).length > 0)
    ),
  }),
]);

export const localConfigFrom = Schema.decodeUnknownSync(LocalConfigFileSchema, {
  onExcessProperty: "error",
});

const decodeDevverFile = Schema.decodeUnknownSync(DevverFileSchema);

export function decodeDevverContent(raw: string): DevverFile {
  if (raw.length > MAX_CONFIG_BYTES) {
    throw new Error("The deployment configuration is too large");
  }
  let value: unknown;
  try {
    value = load(raw);
  } catch {
    throw new Error("The deployment configuration is not valid YAML");
  }
  if (value === null || value === undefined) {
    return {};
  }
  try {
    return decodeDevverFile(value);
  } catch {
    throw new Error("The deployment configuration has an unexpected shape");
  }
}

export const processRecipeFrom = Schema.decodeUnknownSync(ProcessRecipeSchema);
