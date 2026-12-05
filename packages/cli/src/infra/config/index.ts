import fs from "node:fs";
import path from "node:path";
import { cwd } from "node:process";

import {
  LocalConfigFileSchema,
  localConfigFrom,
  ProcessRecipeSchema,
} from "@devver/server";
import { Data, Schema } from "effect";
import { dump, load } from "js-yaml";

import { cliMessages } from "../../core/messages/cli";
import { errorMessages } from "../../core/messages/errors";
import type { ProjectDetection } from "./detect";

const ServiceConfigSchema = Schema.Struct({
  root: Schema.optional(Schema.String),
  install: Schema.optional(Schema.String),
  skipInstall: Schema.optional(Schema.Boolean),
  build: Schema.String,
  start: Schema.String,
  depends: Schema.optional(Schema.Array(Schema.String)),
});

const CloudConfigFileSchema = Schema.Struct({
  project: Schema.String,
  services: Schema.Struct({
    web: Schema.optional(ServiceConfigSchema),
    api: Schema.optional(ServiceConfigSchema),
  }),
  databases: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
  env: Schema.optional(Schema.Record(Schema.String, Schema.String)),
});

const StaticConfigFileSchema = Schema.Struct({
  static: Schema.Struct({
    directory: Schema.optional(Schema.String.check(Schema.isNonEmpty())),
  }),
});

const DevverConfigFileSchema = Schema.Union([
  CloudConfigFileSchema,
  LocalConfigFileSchema,
]);

export type ServiceConfig = typeof ServiceConfigSchema.Type;
export type DevverConfigFile = typeof DevverConfigFileSchema.Type;
export type LocalConfigFile = typeof LocalConfigFileSchema.Type;

interface ProcessRecipeDraft {
  readonly process: { readonly run: string };
}

type LocalConfigSuggestion =
  | typeof StaticConfigFileSchema.Type
  | ProcessRecipeDraft;

export class InitAbortError extends Data.TaggedError("InitAbortError")<{
  message: string;
}> {}

const decodeDevverConfigFile = Schema.decodeUnknownSync(DevverConfigFileSchema);

export function readConfigFile(root?: string): DevverConfigFile | null {
  const targetDir = root ?? cwd();
  const configPath = path.join(targetDir, ".devver.yaml");

  if (!fs.existsSync(configPath)) {
    return null;
  }

  const content = fs.readFileSync(configPath, "utf-8");
  let parsed: unknown;
  try {
    parsed = load(content);
  } catch {
    throw new Error(errorMessages.config.invalidYaml({ path: configPath }));
  }
  try {
    const file = Schema.decodeUnknownSync(
      Schema.Record(Schema.String, Schema.Unknown)
    )(parsed);
    return "project" in file
      ? decodeDevverConfigFile(file)
      : localConfigFrom(file);
  } catch {
    throw new Error(errorMessages.config.invalid({ path: configPath }));
  }
}

export function suggestedLocalConfig(
  detection: ProjectDetection
): LocalConfigSuggestion {
  const [project] = detection.projects;
  if (detection.projects.length !== 1 || project?.root !== ".") {
    throw new InitAbortError({
      message: errorMessages.config.multipleProjects,
    });
  }
  if (project.stack.category === "static") {
    return { static: { directory: "." } };
  }
  const { packageManager, scripts } = project;
  if (packageManager === undefined || project.stack.framework === null) {
    throw new InitAbortError({
      message: errorMessages.config.unknownRunCommand,
    });
  }
  return {
    process: {
      run: scripts?.dev === undefined ? "" : `${packageManager} run dev`,
    },
  };
}

export function serializeConfigFile(
  config: LocalConfigFile | ProjectDetection
): string {
  const localConfig =
    "projects" in config ? suggestedLocalConfig(config) : config;
  if ("process" in localConfig && localConfig.process !== undefined) {
    if (localConfig.process.run.trim() === "") {
      throw new InitAbortError({
        message: errorMessages.config.runRequired,
      });
    }
    try {
      Schema.decodeSync(ProcessRecipeSchema)(localConfig.process);
    } catch {
      throw new InitAbortError({
        message: errorMessages.config.invalidProcessCommand,
      });
    }
  }
  try {
    localConfigFrom(localConfig);
  } catch {
    throw new InitAbortError({
      message: errorMessages.config.invalidLocal,
    });
  }
  return dump(localConfig, { noRefs: true });
}

export function writeConfigFile(
  config: LocalConfigFile | ProjectDetection,
  root?: string
): void {
  const targetDir = root ?? cwd();
  const configPath = path.join(targetDir, ".devver.yaml");

  if (fs.existsSync(configPath)) {
    readConfigFile(targetDir);
    return;
  }
  fs.writeFileSync(configPath, serializeConfigFile(config), {
    flag: "wx",
  });
  console.log(cliMessages.init.configWritten({ path: configPath }));
}
