import { statSync } from "node:fs";
import { join } from "node:path";

import { Console, Effect, Stream } from "effect";

import { cliMessages } from "../../core/messages/cli";
import type { ApiRequestError } from "../../infra/api/client";
import type { LocalTargetSchema } from "../../infra/config/api";
import { watchDirectories } from "../../infra/watch";
import {
  committedConfigChanged,
  getCurrentCommit,
  getRepositoryRoot,
  worktreeConfigDirty,
} from "../git";
import type { DeployAbortError } from "../git";
import { localDeploy } from "./local-deploy";

const CONFIG_PATH = ".devver.yaml";
const WATCH_IDLE_MILLISECONDS = 300;
const IGNORED_PROJECT_SEGMENTS = new Set([
  "node_modules",
  "dist",
  "build",
  "out",
  "coverage",
]);

const projectDirectoryIgnored = (relativeDirectory: string) =>
  relativeDirectory
    .split("/")
    .some(
      (segment) =>
        segment.startsWith(".") || IGNORED_PROJECT_SEGMENTS.has(segment)
    );

const gitDirectoryIgnored = (relativeDirectory: string) =>
  relativeDirectory !== "" &&
  relativeDirectory !== "refs" &&
  !relativeDirectory.startsWith("refs/");

const failureMessage = (error: DeployAbortError | ApiRequestError): string =>
  error instanceof Error && error.message !== ""
    ? error.message
    : cliMessages.watch.unreadableFailure;

export const localDeployWatch = (
  target: typeof LocalTargetSchema.Type,
  verbose: boolean,
  open: boolean,
  service?: string
) =>
  Effect.gen(function* () {
    const deployment = yield* localDeploy(target, verbose, open, service);
    const root = yield* getRepositoryRoot;
    yield* Console.log(cliMessages.watch.started({ root }));
    let deployedCommit = deployment.commit;
    const evaluate = (batch: readonly string[]) =>
      Effect.gen(function* () {
        const commit = yield* getCurrentCommit;
        if (commit === deployedCommit) {
          if (batch.includes(CONFIG_PATH) && (yield* worktreeConfigDirty)) {
            yield* Console.log(cliMessages.watch.configUncommitted);
          }
          return;
        }
        const changed = yield* committedConfigChanged(deployedCommit, commit);
        if (!changed) {
          return;
        }
        yield* Console.log(cliMessages.watch.redeploying);
        const redeployed = yield* localDeploy(
          target,
          verbose,
          false,
          service
        ).pipe(
          Effect.catch((error: DeployAbortError | ApiRequestError) =>
            Console.log(
              cliMessages.watch.redeployFailed({
                message: failureMessage(error),
              })
            ).pipe(Effect.as(undefined))
          )
        );
        if (redeployed !== undefined) {
          deployedCommit = redeployed.commit;
        }
      }).pipe(
        Effect.catch((error: DeployAbortError) =>
          Console.log(cliMessages.watch.gitFailed({ message: error.message }))
        )
      );
    const projectSignal = watchDirectories({
      root,
      ignored: projectDirectoryIgnored,
      idleMilliseconds: WATCH_IDLE_MILLISECONDS,
    });
    const gitDirectory = join(root, ".git");
    const watchingGit =
      statSync(gitDirectory, { throwIfNoEntry: false })?.isDirectory() === true;
    if (!watchingGit) {
      yield* Console.log(cliMessages.watch.gitUnwatchable);
    }
    const signals = watchingGit
      ? Stream.merge(
          projectSignal,
          watchDirectories({
            root: gitDirectory,
            ignored: gitDirectoryIgnored,
            idleMilliseconds: WATCH_IDLE_MILLISECONDS,
          })
        )
      : projectSignal;
    yield* signals.pipe(Stream.runForEach(evaluate));
  });
