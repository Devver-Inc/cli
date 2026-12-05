import { Console, Data, Effect, Option, Runtime } from "effect";

import { cliMessages } from "../core/messages/cli";
import { errorMessages } from "../core/messages/errors";
import { Git } from "../infra/git";
import { Prompt } from "./prompts";

export class DeployAbortError extends Data.TaggedError("DeployAbortError")<{
  message: string;
}> {
  [Runtime.errorReported] = true;
}

const abort = (error: { readonly message: string }) =>
  new DeployAbortError({ message: error.message });

export const checkForGitRepo = Effect.gen(function* () {
  const git = yield* Git;
  const cwd = process.cwd();
  yield* git.repositoryRoot(cwd).pipe(
    Effect.catchIf(
      (error) => error.reason === "missing-repository",
      () =>
        Effect.gen(function* () {
          yield* Console.log(cliMessages.git.noRepository);
          const initialize = yield* Prompt.select({
            message: cliMessages.git.initialize,
            options: Prompt.Questions.YNOpts,
          });
          if (initialize !== true) {
            return yield* new DeployAbortError({
              message: errorMessages.git.repositoryRequired,
            });
          }
          yield* git.initialize(cwd);
          yield* Console.log(cliMessages.git.initialized);
          return undefined;
        })
    )
  );
  yield* git.currentCommit(cwd).pipe(
    Effect.catchIf(
      (error) => error.reason === "unborn-head",
      () =>
        Effect.gen(function* () {
          yield* Console.log(cliMessages.git.noCommits);
          const commit = yield* Prompt.select({
            message: cliMessages.git.initialCommit,
            options: Prompt.Questions.YNOpts,
          });
          if (commit !== true) {
            return yield* new DeployAbortError({
              message: errorMessages.git.commitRequired,
            });
          }
          yield* git.stageAll(cwd);
          yield* git.initialCommit(cwd);
          yield* Console.log(cliMessages.git.committed);
          return undefined;
        })
    )
  );
}).pipe(Effect.mapError(abort));

export const getCurrentBranch = Effect.gen(function* () {
  const git = yield* Git;
  const branch = yield* git.currentBranch(process.cwd());
  yield* Console.log(cliMessages.git.branch({ branch }));
  return branch;
}).pipe(Effect.mapError(abort));

export const getRepositoryRoot = Effect.gen(function* () {
  const git = yield* Git;
  return yield* git.repositoryRoot(process.cwd());
}).pipe(Effect.mapError(abort));

export const getRepositoryRootIfAny = Effect.gen(function* () {
  const git = yield* Git;
  return yield* git.repositoryRoot(process.cwd()).pipe(
    Effect.asSome,
    Effect.catchIf(
      (error) => error.reason === "missing-repository",
      () => Effect.succeed(Option.none<string>())
    ),
    Effect.mapError(abort)
  );
});

export const getCurrentCommit = Effect.gen(function* () {
  const git = yield* Git;
  return yield* git.currentCommit(process.cwd());
}).pipe(Effect.mapError(abort));

export const checkRemoteBranch = Effect.fnUntraced(function* (
  pushUrl: string,
  branch: string
) {
  const git = yield* Git;
  if (yield* git.remoteBranchExists(process.cwd(), pushUrl, branch)) {
    yield* Console.log(cliMessages.git.remoteExists({ branch }));
    return true;
  }
  yield* Console.log(cliMessages.git.remoteMissing({ branch }));
  const choice = yield* Prompt.select({
    message: cliMessages.git.createRemote({ branch }),
    options: Prompt.Questions.YNOpts,
  });
  if (choice !== true) {
    return yield* new DeployAbortError({
      message: errorMessages.git.branchRequired,
    });
  }
  yield* Console.log(cliMessages.git.remotePlanned({ branch }));
  return false;
}, Effect.mapError(abort));

export const pushBranch = Effect.fnUntraced(function* (
  pushUrl: string,
  branch: string
) {
  const git = yield* Git;
  yield* git.pushBranch(process.cwd(), pushUrl, branch);
}, Effect.mapError(abort));

export const checkForConflicts = Effect.fnUntraced(function* (
  pushUrl: string,
  branch: string,
  remoteBranchExists: boolean
) {
  if (!remoteBranchExists) {
    return undefined;
  }
  const git = yield* Git;
  const cwd = process.cwd();
  yield* git.fetchBranch(cwd, pushUrl, branch);
  const { behind } = yield* git.aheadBehind(cwd);
  if (behind > 0) {
    yield* Console.log(cliMessages.git.behind({ behind }));
    return yield* new DeployAbortError({
      message: errorMessages.git.behindRemote,
    });
  }
  yield* Console.log(cliMessages.git.noConflicts({ branch }));
  return undefined;
}, Effect.mapError(abort));
