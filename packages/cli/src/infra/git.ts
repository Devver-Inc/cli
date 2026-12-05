import { Cause, Context, Data, Effect, Layer, Schema, Stream } from "effect";
import * as ChildProcess from "effect/process/ChildProcess";
import { ChildProcessSpawner } from "effect/process/ChildProcessSpawner";

import { errorMessages } from "../core/messages/errors";

const commitHash = /^[a-f0-9]{40,64}$/iu;
const aheadBehind = /^(?<ahead>\d+)\s+(?<behind>\d+)$/u;
const remote = Schema.decodeUnknownEffect(
  Schema.String.check(Schema.isPattern(/^(?!-)[^\0\r\n]+$/u))
);
const MAX_OUTPUT_BYTES = 1024 * 1024;
const TIMEOUT_MS = 60_000;

export class GitFailure extends Data.TaggedError("GitFailure")<{
  reason: "missing-repository" | "unborn-head" | "detached-head" | "command";
  message: string;
}> {}

const failed = (message: string) =>
  new GitFailure({ reason: "command", message });

const collect = <E>(stream: Stream.Stream<Uint8Array, E>) =>
  Stream.decodeText(stream).pipe(
    Stream.runFoldEffect(
      () => ({ text: "", size: 0 }),
      (state, chunk) => {
        const size = state.size + chunk.length;
        return size > MAX_OUTPUT_BYTES
          ? Effect.fail(failed(errorMessages.git.outputLimit))
          : Effect.succeed({ text: state.text + chunk, size });
      }
    ),
    Effect.map(({ text }) => text.trim())
  );

const makeGit = (spawner: ChildProcessSpawner["Service"]) => {
  const run = Effect.fnUntraced(
    function* (cwd: string, args: readonly string[]) {
      const handle = yield* spawner
        .spawn(
          ChildProcess.make("git", args, {
            cwd,
            env: { LC_ALL: "C", GIT_TERMINAL_PROMPT: "0" },
            extendEnv: true,
            windowsHide: true,
            forceKillAfter: 1000,
          })
        )
        .pipe(Effect.mapError(() => failed(errorMessages.git.spawn)));
      return yield* Effect.all(
        {
          code: handle.exitCode,
          stdout: collect(handle.stdout),
          stderr: collect(handle.stderr),
        },
        { concurrency: "unbounded" }
      );
    },
    Effect.timeout(TIMEOUT_MS),
    Effect.mapError((error) =>
      error instanceof GitFailure
        ? error
        : failed(
            Cause.isTimeoutError(error)
              ? errorMessages.git.timeout
              : errorMessages.git.process
          )
    ),
    Effect.scoped
  );

  const command = Effect.fnUntraced(function* (
    cwd: string,
    operation: string,
    args: readonly string[]
  ) {
    const result = yield* run(cwd, args);
    if (result.code !== 0) {
      return yield* failed(
        errorMessages.git.exit({ operation, code: result.code })
      );
    }
    return result.stdout;
  });

  const remoteCommand = Effect.fnUntraced(function* (
    cwd: string,
    operation: string,
    url: string,
    branch: string
  ) {
    yield* remote(url).pipe(
      Effect.mapError(() => failed(errorMessages.git.invalidRemote))
    );
    return yield* command(cwd, operation, [
      operation,
      ...(operation === "ls-remote" ? ["--heads"] : []),
      "--",
      url,
      operation === "push"
        ? `refs/heads/${branch}:refs/heads/${branch}`
        : `refs/heads/${branch}`,
    ]);
  });

  return {
    repositoryRoot: Effect.fnUntraced(function* (cwd: string) {
      const result = yield* run(cwd, ["rev-parse", "--show-toplevel"]);
      if (result.code !== 0) {
        return yield* result.stderr.includes("not a git repository")
          ? new GitFailure({
              reason: "missing-repository",
              message: errorMessages.git.missingRepository,
            })
          : failed(
              errorMessages.git.exit({
                operation: "rev-parse --show-toplevel",
                code: result.code,
              })
            );
      }
      if (result.stdout === "") {
        return yield* failed(errorMessages.git.outsideWorktree);
      }
      return result.stdout;
    }),
    currentCommit: Effect.fnUntraced(function* (cwd: string) {
      const result = yield* run(cwd, ["rev-parse", "--verify", "HEAD"]);
      if (result.code !== 0) {
        return yield* result.stderr.includes("Needed a single revision")
          ? new GitFailure({
              reason: "unborn-head",
              message: errorMessages.git.unbornHead,
            })
          : failed(
              errorMessages.git.exit({
                operation: "rev-parse HEAD",
                code: result.code,
              })
            );
      }
      if (!commitHash.test(result.stdout)) {
        return yield* failed(errorMessages.git.invalidCommit);
      }
      return result.stdout;
    }),
    currentBranch: Effect.fnUntraced(function* (cwd: string) {
      const branch = yield* command(cwd, "rev-parse branch", [
        "rev-parse",
        "--abbrev-ref",
        "HEAD",
      ]);
      if (branch === "" || branch === "HEAD") {
        return yield* new GitFailure({
          reason: "detached-head",
          message: errorMessages.git.detachedHead,
        });
      }
      return branch;
    }),
    initialize: (cwd: string) =>
      command(cwd, "init", ["init"]).pipe(Effect.asVoid),
    stageAll: (cwd: string) =>
      command(cwd, "add", ["add", "."]).pipe(Effect.asVoid),
    initialCommit: (cwd: string) =>
      command(cwd, "commit", ["commit", "-m", "Initial commit"]).pipe(
        Effect.asVoid
      ),
    remoteBranchExists: (cwd: string, url: string, branch: string) =>
      remoteCommand(cwd, "ls-remote", url, branch).pipe(
        Effect.map((output) => output !== "")
      ),
    fetchBranch: (cwd: string, url: string, branch: string) =>
      remoteCommand(cwd, "fetch", url, branch).pipe(Effect.asVoid),
    pushBranch: (cwd: string, url: string, branch: string) =>
      remoteCommand(cwd, "push", url, branch).pipe(Effect.asVoid),
    aheadBehind: Effect.fnUntraced(function* (cwd: string) {
      yield* command(cwd, "merge-base", ["merge-base", "HEAD", "FETCH_HEAD"]);
      const counts = aheadBehind.exec(
        yield* command(cwd, "rev-list", [
          "rev-list",
          "--left-right",
          "--count",
          "HEAD...FETCH_HEAD",
        ])
      );
      const ahead = Number(counts?.groups?.ahead);
      const behind = Number(counts?.groups?.behind);
      if (!Number.isSafeInteger(ahead) || !Number.isSafeInteger(behind)) {
        return yield* failed(errorMessages.git.invalidCounts);
      }
      return { ahead, behind };
    }),
  };
};

export class Git extends Context.Service<Git, ReturnType<typeof makeGit>>()(
  "@devver-inc/cli/infra/git"
) {
  static readonly layer = Layer.effect(
    Git,
    Effect.map(ChildProcessSpawner, (spawner) => Git.of(makeGit(spawner)))
  );
}
