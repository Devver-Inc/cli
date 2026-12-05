import { resolve } from "node:path";

import { Cause, Console, Effect } from "effect";
import { Command } from "effect/cli";

import { cliMessages } from "../../core/messages/cli";
import { errorMessages } from "../../core/messages/errors";
import {
  InitAbortError,
  readConfigFile,
  serializeConfigFile,
  suggestedLocalConfig,
  writeConfigFile,
} from "../../infra/config";
import { readConfig } from "../../infra/config/api";
import { detectProject } from "../../infra/config/detect";
import { codeBlock } from "../code-block";
import { Prompt } from "../prompts";

export const init = Command.make("init", {}, () =>
  Effect.gen(function* () {
    if ((yield* Effect.try(() => readConfigFile())) !== null) {
      yield* Console.log(cliMessages.init.configExists);
      return;
    }
    const target = yield* Effect.tryPromise(readConfig);
    const detection = yield* Effect.tryPromise(async () => detectProject());
    yield* Console.log(cliMessages.init.detection);
    for (const project of detection.projects) {
      yield* Console.log(
        cliMessages.init.project({
          root: project.root,
          framework: project.stack.framework,
          category: project.stack.category,
        })
      );
    }
    if (target["local-target"] === undefined) {
      // oxlint-disable-next-line typescript/consistent-return -- A failed Effect exits init before writing a config.
      return yield* new InitAbortError({
        message:
          target["cloud-target"] === true
            ? cliMessages.init.cloudUnsupported
            : cliMessages.init.noTarget,
      });
    }
    const suggested = yield* Effect.try({
      try: () => suggestedLocalConfig(detection),
      catch: (error) =>
        error instanceof InitAbortError ? error : new Cause.UnknownError(error),
    });
    if ("process" in suggested) {
      const run = yield* Prompt.input(
        cliMessages.init.runCommand,
        suggested.process.run
      );
      if (run === Prompt.cancelled) {
        // oxlint-disable-next-line typescript/consistent-return -- A failed Effect exits init before any write.
        return yield* new InitAbortError({
          message: cliMessages.init.cancelled,
        });
      }
      if (run.trim() === "") {
        // oxlint-disable-next-line typescript/consistent-return -- A failed Effect exits init before any write.
        return yield* new InitAbortError({
          message: errorMessages.config.runRequired,
        });
      }
      const config = { process: { run } };
      const preview = yield* Effect.try({
        try: () => serializeConfigFile(config),
        catch: (error) =>
          error instanceof InitAbortError
            ? error
            : new Cause.UnknownError(error),
      });
      yield* Console.log(
        cliMessages.init.fileToCreate({ path: resolve(".devver.yaml") })
      );
      yield* Console.log(codeBlock(".devver.yaml", preview));
      yield* Console.log("");
      const confirmed = yield* Prompt.select({
        message: cliMessages.init.confirm,
        options: Prompt.Questions.YNOpts,
      });
      if (confirmed !== true) {
        // oxlint-disable-next-line typescript/consistent-return -- A failed Effect exits init before any write.
        return yield* new InitAbortError({
          message: cliMessages.init.cancelled,
        });
      }
      yield* Effect.try({
        try: () => {
          writeConfigFile(config);
        },
        catch: (error) =>
          error instanceof InitAbortError
            ? error
            : new Cause.UnknownError(error),
      });
    } else {
      yield* Effect.try({
        try: () => {
          writeConfigFile(suggested);
        },
        catch: (error) =>
          error instanceof InitAbortError
            ? error
            : new Cause.UnknownError(error),
      });
    }
  })
).pipe(Command.withDescription(cliMessages.init.description));
