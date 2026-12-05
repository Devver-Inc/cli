import { Schema } from "effect";

import { DeployFailure } from "../api";
import {
  CommandSchema,
  decodeDevverContent,
  localConfigFrom,
  ProcessSecretsSchema,
  RunCommandSchema,
  ServiceRootSchema,
} from "../workloads/config";
import { CompositionIntentSchema } from "./composition";

export const StaticSpecificationSchema = Schema.Struct({
  kind: Schema.Literals(["static"]),
  directory: Schema.optional(Schema.String.check(Schema.isNonEmpty())),
  root: Schema.optional(ServiceRootSchema),
  intent: Schema.optional(CompositionIntentSchema),
});

export const ProcessSpecificationSchema = Schema.Struct({
  kind: Schema.Literals(["process"]),
  install: Schema.optional(CommandSchema),
  build: Schema.optional(CommandSchema),
  run: RunCommandSchema,
  secrets: Schema.optional(ProcessSecretsSchema),
  root: Schema.optional(ServiceRootSchema),
  intent: Schema.optional(CompositionIntentSchema),
});

export const DeploymentSpecificationSchema = Schema.Union([
  StaticSpecificationSchema,
  ProcessSpecificationSchema,
]);

export type DeploymentSpecification = typeof DeploymentSpecificationSchema.Type;

export const withDefaultIntent = (
  specification: DeploymentSpecification
): DeploymentSpecification =>
  specification.intent === undefined
    ? {
        ...specification,
        intent: {
          service: "default",
          selector: "default",
          root: specification.root ?? ".",
          depends_on: [],
          bindings: { build: {}, runtime: {} },
        },
      }
    : specification;

const failure = (message: string) =>
  new DeployFailure({ stage: "config", message: `config: ${message}` });

const selectedService = (
  config: ReturnType<typeof localConfigFrom>,
  selector?: string
) => {
  if (!("services" in config)) {
    return config.service ?? "default";
  }
  const names = Object.keys(config.services);
  return selector ?? (names.length === 1 ? names[0] : undefined);
};

const isDependencyName = (
  dependency: string | { readonly service: string }
): dependency is string => typeof dependency === "string";

export const specificationOf = (
  committed: string | null,
  selector?: string
): DeploymentSpecification | DeployFailure => {
  try {
    const file = committed === null ? {} : decodeDevverContent(committed);
    if (Object.keys(file).length === 0) {
      return selector === undefined || selector === "default"
        ? { kind: "static" }
        : failure("the selected service does not exist");
    }
    const config = localConfigFrom(file);
    const service = selectedService(config, selector);
    if (service === undefined) {
      return failure(
        `select one service with --service: ${Object.keys("services" in config ? config.services : {}).join(", ")}`
      );
    }
    const recipe =
      "services" in config
        ? new Map(Object.entries(config.services)).get(service)
        : config;
    if (
      recipe === undefined ||
      (selector !== undefined && selector !== service)
    ) {
      return failure("the selected service does not exist");
    }
    const legacy = Object.keys(file).every(
      (key) => key === "static" || key === "process"
    );
    const root = recipe.root ?? ".";
    const intent = Schema.decodeSync(CompositionIntentSchema)({
      service,
      app: config.app,
      root,
      selector: service,
      depends_on: (recipe.depends_on ?? []).map((dependency) =>
        isDependencyName(dependency) ? { service: dependency } : dependency
      ),
      bindings: {
        build: recipe.bindings?.build ?? {},
        runtime: recipe.bindings?.runtime ?? {},
      },
    });
    const metadata = legacy ? {} : { root, intent };
    return recipe.process === undefined
      ? { kind: "static", ...recipe.static, ...metadata }
      : { kind: "process", ...recipe.process, ...metadata };
  } catch {
    return failure("the committed configuration is not usable");
  }
};
