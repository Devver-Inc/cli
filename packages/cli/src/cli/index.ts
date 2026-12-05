#!/usr/bin/env node
import { tracingLayer } from "@devver/server";
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Console, Effect, Layer, Option, Runtime } from "effect";
import { CliConfig, Command, GlobalFlag } from "effect/cli";

import pkg from "../../../../package.json" with { type: "json" };
import { Git } from "../infra/git";
import { versionLine } from "../infra/version";
import { attach } from "./commands/attach";
import { auth } from "./commands/auth";
import { cloud } from "./commands/cloud";
import { completionsCommand, CompletionScript } from "./commands/completions";
import { config } from "./commands/config";
import { deploy } from "./commands/deploy";
import { detach } from "./commands/detach";
import { init } from "./commands/init";
import { merge } from "./commands/merge";
import { newCommand } from "./commands/new";
import { organization } from "./commands/organization";
import { project } from "./commands/project";
import { publish } from "./commands/publish";
import { remove } from "./commands/remove";
import { repos } from "./commands/repos";
import { secret } from "./commands/secret";
import { server } from "./commands/server";
import { service } from "./commands/service";
import { tui } from "./commands/tui";
import { unpublish } from "./commands/unpublish";
import { update } from "./commands/update";
import {
  deploymentIds,
  extendCompletions,
  serverNames,
} from "./completion/scripts";
import { root } from "./root";

const printExpected = (error: {
  readonly message: string;
  [Runtime.errorReported]?: boolean;
}) =>
  Effect.gen(function* () {
    yield* Console.error(error.message);
    error[Runtime.errorReported] = false;
  });

const subcommands = [
  attach,
  auth,
  cloud,
  completionsCommand,
  config,
  deploy,
  detach,
  init,
  merge,
  newCommand,
  organization,
  project,
  publish,
  remove,
  repos,
  secret,
  server,
  service,
  tui,
  unpublish,
  update,
] as const;

const helpTree = root.pipe(Command.withSubcommands(subcommands));
const showRootHelp = Effect.gen(function* () {
  const { builtIns } = yield* CliConfig.CliConfig;
  yield* GlobalFlag.Help.run(true, {
    builtIns,
    command: helpTree,
    commandPath: ["devver"],
    version: versionLine(pkg.version),
  });
});

const help = Command.make("help", {}, () => showRootHelp).pipe(
  Command.withDescription("Show command help")
);

export const cli = root.pipe(
  Command.withHandler(() => showRootHelp),
  Command.withSubcommands([...subcommands, help])
);

const isCompletionScript = (value: unknown): value is string =>
  typeof value === "string";

const isConsoleMember = (
  target: Console.Console,
  property: PropertyKey
): property is keyof Console.Console => property in target;

const completionScript = CompletionScript.of({
  generate: (shell) =>
    Effect.gen(function* () {
      const original = yield* Console.Console;
      let script = "";
      yield* GlobalFlag.Completions.run(Option.some(shell), {
        command: cli,
        commandPath: ["devver"],
        version: versionLine(pkg.version),
        builtIns: GlobalFlag.BuiltIns,
      }).pipe(
        Effect.provideService(
          Console.Console,
          new Proxy(original, {
            get(target, property) {
              if (property === "log") {
                return (...messages: readonly unknown[]) => {
                  for (const message of messages) {
                    if (isCompletionScript(message)) {
                      script += message;
                    }
                  }
                };
              }
              return isConsoleMember(target, property)
                ? target[property]
                : undefined;
            },
          })
        )
      );
      return `${extendCompletions(script, shell)}\n`;
    }),
});

declare const DEVVER_STANDALONE_ENTRY: boolean;
if (
  import.meta.main ||
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Build-only constant is absent in source and npm.
  (typeof DEVVER_STANDALONE_ENTRY === "boolean" && DEVVER_STANDALONE_ENTRY)
) {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--completion-server-names") {
    NodeRuntime.runMain(serverNames);
  } else if (args.length === 1 && args[0] === "--completion-deployment-ids") {
    NodeRuntime.runMain(deploymentIds);
  } else {
    const completion =
      args.find((arg) => arg.startsWith("--completions="))?.split("=")[1] ??
      (args[0] === "--completions" ? args[1] : undefined);
    const program = Command.run(cli, {
      version: versionLine(pkg.version),
    }).pipe(Effect.provideService(CompletionScript, completionScript));
    const withCompletions =
      completion === undefined
        ? program
        : Effect.gen(function* () {
            const original = yield* Console.Console;
            return yield* program.pipe(
              Effect.provideService(
                Console.Console,
                new Proxy(original, {
                  get(target, property) {
                    if (property === "log") {
                      return (...messages: readonly unknown[]) => {
                        for (const message of messages) {
                          original.log(
                            isCompletionScript(message)
                              ? extendCompletions(message, completion)
                              : message
                          );
                        }
                      };
                    }
                    return isConsoleMember(target, property)
                      ? target[property]
                      : undefined;
                  },
                })
              )
            );
          });
    const command = subcommands.some((entry) => entry.name === args[0])
      ? `devver ${args[0]}`
      : "devver";
    NodeRuntime.runMain(
      withCompletions.pipe(
        Effect.withSpan(command),
        Effect.tapErrorTag("DeployAbortError", printExpected),
        Effect.tapErrorTag("InitAbortError", printExpected),
        Effect.tapErrorTag("CompletionInstallError", printExpected),
        Effect.tapErrorTag("ServerCreateError", printExpected),
        Effect.tapErrorTag("ServerLifecycleError", printExpected),
        Effect.tapErrorTag("UpdateError", printExpected),
        // @effect-diagnostics-next-line strictEffectProvide:off
        Effect.provide(
          Layer.mergeAll(
            Git.layer.pipe(Layer.provideMerge(NodeServices.layer)),
            tracingLayer("devver-cli")
          )
        )
      )
    );
  }
}
