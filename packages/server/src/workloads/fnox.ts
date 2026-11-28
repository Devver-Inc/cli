import { lstat, mkdir, readFile, readdir, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";

import { Data, Effect, Schema } from "effect";
import type { ChildProcessSpawner } from "effect/process/ChildProcessSpawner";
import { parse } from "smol-toml";

import { runProcess } from "../exec";
import { locateFnox } from "../packaged-tools";
import { safeEnvironmentName } from "./environment";
import { insideDirectory } from "./root";
import type { WorkloadTarget } from "./types";

const MAX_CONFIG_BYTES = 65_536;
const configSchema = Schema.Struct({
  root: Schema.optional(Schema.Literal(true)),
  default_provider: Schema.optional(Schema.String),
  providers: Schema.Record(
    Schema.String,
    Schema.Struct({
      type: Schema.Literal("age"),
      recipients: Schema.Array(
        Schema.String.check(
          Schema.isPattern(/^(?:age1[0-9a-z]+|ssh-(?:ed25519|rsa) .+)$/u)
        )
      ).check(Schema.isMinLength(1)),
    })
  ),
  secrets: Schema.Record(
    Schema.String,
    Schema.Struct({
      provider: Schema.optional(Schema.String),
      value: Schema.String,
      description: Schema.optional(Schema.String),
    })
  ).check(
    Schema.makeFilter((secrets) =>
      Object.keys(secrets).every(
        (name) =>
          safeEnvironmentName(name) &&
          !["HOST", "HOSTNAME", "PORT"].includes(name.toUpperCase())
      )
    )
  ),
});
const decodeConfig = Schema.decodeUnknownSync(configSchema, {
  onExcessProperty: "error",
});

export class FnoxPrepareFailure extends Data.TaggedError("FnoxPrepareFailure")<{
  readonly message: string;
}> {}

const invalid = () =>
  new FnoxPrepareFailure({
    message:
      "Fnox requires a contained age-only encrypted configuration and an owner-only identity outside the checkout",
  });
const unavailable = () =>
  new FnoxPrepareFailure({
    message:
      "Fnox could not resolve deployment secrets non-interactively; check the provisioned identity and committed fnox configuration",
  });

async function privatePath(path: string, directory: boolean) {
  const stat = await lstat(path);
  if (
    (directory ? !stat.isDirectory() : !stat.isFile()) ||
    stat.uid !== process.getuid?.() ||
    stat.mode % 0o100 !== 0
  ) {
    throw invalid();
  }
}

async function launchSettings(
  config: string,
  target: WorkloadTarget,
  directory: string
) {
  if (
    process.platform === "win32" ||
    isAbsolute(config) ||
    config.includes("\\")
  ) {
    throw invalid();
  }
  const requested = resolve(directory, config);
  const file = await realpath(requested);
  if (
    !insideDirectory(directory, requested) ||
    !insideDirectory(directory, file)
  ) {
    throw invalid();
  }
  const stat = await lstat(file);
  if (!stat.isFile() || stat.size > MAX_CONFIG_BYTES) {
    throw invalid();
  }
  const parsed = decodeConfig(parse(await readFile(file, "utf-8")));
  for (const secret of Object.values(parsed.secrets)) {
    const provider = secret.provider ?? parsed.default_provider;
    if (
      provider === undefined ||
      parsed.providers[provider] === undefined ||
      !Buffer.from(secret.value, "base64")
        .toString("utf-8")
        .startsWith("age-encryption.org/v1\n")
    ) {
      throw invalid();
    }
  }
  const identity = join(
    target.fnoxConfigDirectory ?? join(homedir(), ".config", "devver", "fnox"),
    "age.txt"
  );
  if (!isAbsolute(identity)) {
    throw invalid();
  }
  await privatePath(identity, false);
  await privatePath(dirname(identity), true);
  const actualIdentity = await realpath(identity);
  const checkout = await realpath(target.worktree);
  if (insideDirectory(checkout, actualIdentity)) {
    throw invalid();
  }
  const isolated = join(target.directory, "fnox");
  await mkdir(isolated, { mode: 0o700, recursive: true });
  await privatePath(isolated, true);
  if ((await readdir(isolated)).length !== 0) {
    throw invalid();
  }
  return { file, identity: actualIdentity, isolated, checkout };
}

export const prepareFnoxLaunch = (
  config: string,
  target: WorkloadTarget,
  directory: string,
  command: readonly string[],
  environment: Readonly<Record<string, string>>
): Effect.Effect<readonly string[], FnoxPrepareFailure, ChildProcessSpawner> =>
  Effect.gen(function* () {
    const settings = yield* Effect.tryPromise({
      try: async () => await launchSettings(config, target, directory),
      catch: invalid,
    });
    yield* runProcess(
      "git",
      [
        "cat-file",
        "-e",
        `HEAD:${relative(settings.checkout, settings.file).replaceAll("\\", "/")}`,
      ],
      {
        cwd: settings.checkout,
        timeoutMs: 10_000,
        maxBufferBytes: 1024,
      }
    ).pipe(Effect.mapError(invalid));
    const fnox = yield* Effect.tryPromise({
      try: locateFnox,
      catch: () =>
        new FnoxPrepareFailure({
          message: "This installation has no packaged fnox executable",
        }),
    });
    const launch = [
      "/usr/bin/env",
      "-i",
      `HOME=${homedir()}`,
      `PATH=${process.env.PATH ?? "/usr/bin:/bin"}`,
      `FNOX_CONFIG_DIR=${settings.isolated}`,
      `FNOX_AGE_KEY_FILE=${settings.identity}`,
      fnox,
      "--no-daemon",
      "--non-interactive",
      "--if-missing",
      "error",
      "--profile",
      "default",
      "-c",
      settings.file,
      "exec",
      "--redact",
      "--",
    ];
    yield* runProcess(
      launch[0] ?? "/usr/bin/env",
      [...launch.slice(1), "/usr/bin/true"],
      {
        cwd: directory,
        env: {},
        timeoutMs: 20_000,
        maxBufferBytes: 1024,
        forceKillAfterMs: 1000,
      }
    ).pipe(Effect.mapError(unavailable));
    return [
      ...launch,
      "/usr/bin/env",
      ...Object.entries(environment).map(([name, value]) => `${name}=${value}`),
      ...command,
    ];
  });
