import { homedir } from "node:os";
import { sep } from "node:path";
import { styleText } from "node:util";

import { Cause, Console, Context, Effect, Option } from "effect";
import { Command, Flag } from "effect/cli";

import {
  applyCompletionInstall,
  CompletionInstallError,
  detectShell,
  planCompletionInstall,
} from "../../infra/completion/install";
import type { Shell } from "../../infra/completion/install";
import { Prompt } from "../prompts";

export class CompletionScript extends Context.Service<
  CompletionScript,
  {
    generate: (shell: Shell) => Effect.Effect<string>;
  }
>()("@devver-inc/cli/cli/commands/completions/CompletionScript") {}

const install = Command.make(
  "install",
  {
    shell: Flag.Literals("shell", ["bash", "zsh", "fish", "sh"]).pipe(
      Flag.optional,
      Flag.withDescription("Shell to configure; defaults to $SHELL")
    ),
    dryRun: Flag.Boolean("dry-run").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Show the plan without writing files")
    ),
    yes: Flag.Boolean("yes").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Apply the displayed plan without prompting")
    ),
  },
  ({ shell, dryRun, yes }) =>
    Effect.gen(function* () {
      const selected = yield* Effect.try({
        try: () => {
          const value = Option.getOrElse(shell, detectShell);
          return value === "sh" ? "bash" : value;
        },
        catch: (error) =>
          error instanceof CompletionInstallError
            ? error
            : new Cause.UnknownError(error),
      });
      const { generate } = yield* CompletionScript;
      const script = yield* generate(selected);
      const changes = yield* Effect.tryPromise(async () =>
        planCompletionInstall(selected, script)
      );
      if (changes.length === 0) {
        return yield* Console.log(
          `${selected} completions are already installed and up to date.`
        );
      }
      yield* Console.log(
        `\n${styleText("bold", `Install ${selected} completions`)}\n`
      );
      const home = `${homedir()}${sep}`;
      for (const change of changes) {
        const path = change.path.startsWith(home)
          ? `~/${change.path.slice(home.length)}`
          : change.path;
        const action = change.before === null ? "Create" : "Update";
        yield* Console.log(
          `  ${change.startup ? "Append to" : action} ${styleText("cyan", path)}`
        );
        if (change.startup) {
          yield* Console.log(styleText("dim", "    ╭─ Shell code to append"));
          for (const line of change.after
            .slice((change.before ?? "").length)
            .trim()
            .split("\n")) {
            yield* Console.log(
              `    ${styleText("dim", "│")} ${styleText("cyan", line)}`
            );
          }
          yield* Console.log(styleText("dim", "    ╰─"));
        }
        yield* Console.log("");
      }
      if (dryRun) {
        return yield* Console.log("Preview only. No files changed.");
      }
      if (!yes) {
        if (!process.stdin.isTTY) {
          return yield* new CompletionInstallError({
            message:
              "No files changed. Use --yes to apply this plan non-interactively.",
          });
        }
        const answer = yield* Prompt.select({
          message: "Apply these changes?",
          options: Prompt.Questions.YNOpts,
        });
        if (answer !== "Yes") {
          return yield* new CompletionInstallError({
            message: "Installation cancelled. No files changed.",
          });
        }
      }
      yield* Effect.tryPromise(async () => applyCompletionInstall(changes));
      return yield* Console.log(
        "Completions installed. Open a new shell to activate them."
      );
    })
).pipe(
  Command.withDescription("Preview and install completions for your shell")
);
export const completionsCommand = Command.make("completions").pipe(
  Command.withDescription("Manage shell completions"),
  Command.withSubcommands([install])
);
