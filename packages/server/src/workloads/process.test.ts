import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  NodeChildProcessSpawner,
  NodeFileSystem,
  NodePath,
} from "@effect/platform-node";
import { Effect, Layer } from "effect";
import * as ChildProcess from "effect/process/ChildProcess";
import { ChildProcessSpawner, make } from "effect/process/ChildProcessSpawner";

import type { ProcessRecipe } from "./config";
import { prepareProcess } from "./process";
import type { WorkloadTarget } from "./types";

const childProcesses = NodeChildProcessSpawner.layer.pipe(
  Layer.provide(NodeFileSystem.layer),
  Layer.provide(NodePath.layer)
);

async function resolveDevCommand(dev: string) {
  const root = mkdtempSync(join(tmpdir(), "devver-process-launch-"));
  try {
    writeFileSync(
      join(root, "package.json"),
      JSON.stringify({ scripts: { dev } })
    );

    const daemon = await Effect.runPromise(
      prepareProcess(
        { install: "git --version", run: "npm run dev" },
        { worktree: root, directory: root, port: 45_678 }
      ).pipe(
        // @effect-diagnostics-next-line strictEffectProvide:off
        Effect.provide(childProcesses)
      )
    );
    return daemon.command;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("Astro stays in the foreground on its reserved loopback port", async () => {
  expect(await resolveDevCommand("astro dev")).toEqual([
    "npm",
    "run",
    "dev",
    "--",
    "--host",
    "127.0.0.1",
    "--port",
    "45678",
    "--ignore-lock",
  ]);
});

test("a dev script keeps its reserved port when it already carries arguments", async () => {
  expect(await resolveDevCommand("vite dev --open")).toEqual([
    "npm",
    "run",
    "dev",
    "--",
    "--host",
    "127.0.0.1",
    "--port",
    "45678",
  ]);
});

test("Next binds with its own host flag", async () => {
  expect(await resolveDevCommand("next dev --turbo")).toEqual([
    "npm",
    "run",
    "dev",
    "--",
    "--hostname",
    "127.0.0.1",
    "--port",
    "45678",
  ]);
});

test("a custom dev script binds itself instead of receiving flags", async () => {
  expect(await resolveDevCommand("node server.js")).toEqual([
    "npm",
    "run",
    "dev",
  ]);
});

async function prepareRecorded(recipe: ProcessRecipe, target: WorkloadTarget) {
  const commands: ChildProcess.StandardCommand[] = [];
  const observing = Layer.effect(
    ChildProcessSpawner,
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner;
      return make((command) => {
        if (command._tag === "StandardCommand") {
          commands.push(command);
          if (
            command.command.endsWith("aube") ||
            ["npm", "pnpm", "yarn", "bun"].includes(command.command)
          ) {
            return spawner.spawn(
              ChildProcess.make("git", ["--version"], command.options)
            );
          }
        }
        return spawner.spawn(command);
      });
    })
  ).pipe(Layer.provide(childProcesses));
  const daemon = await Effect.runPromise(
    prepareProcess(recipe, target).pipe(
      // @effect-diagnostics-next-line strictEffectProvide:off
      Effect.provide(observing)
    )
  );
  return { daemon, commands };
}

async function preparationFailure(
  recipe: ProcessRecipe,
  target: WorkloadTarget
) {
  return await Effect.runPromise(
    prepareProcess(recipe, target).pipe(
      Effect.flip,
      // @effect-diagnostics-next-line strictEffectProvide:off
      Effect.provide(childProcesses)
    )
  );
}

function commitFiles(directory: string) {
  for (const args of [
    ["init", "-q"],
    ["add", "."],
    [
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "-qm",
      "fixture",
    ],
  ]) {
    execFileSync("git", args, { cwd: directory, stdio: "pipe" });
  }
}

test("build and runtime bindings stay in their phases and the server owns binding addresses", async () => {
  const root = mkdtempSync(join(tmpdir(), "devver-process-bindings-"));
  try {
    const service = join(root, "web");
    mkdirSync(service);
    writeFileSync(
      join(service, "install.mjs"),
      'import{writeFileSync}from"node:fs";writeFileSync("install.json",JSON.stringify({cwd:process.cwd(),build:process.env.BUILD_API_URL,runtime:process.env.RUNTIME_API_URL}));'
    );
    writeFileSync(
      join(service, "build.mjs"),
      'import{writeFileSync}from"node:fs";writeFileSync("build.json",JSON.stringify({cwd:process.cwd(),build:process.env.BUILD_API_URL,runtime:process.env.RUNTIME_API_URL}));'
    );
    const { daemon } = await prepareRecorded(
      {
        install: "node install.mjs",
        build: "node build.mjs",
        run: "node server.mjs",
      },
      {
        worktree: root,
        directory: root,
        root: "web",
        port: 45_678,
        buildEnv: { BUILD_API_URL: "http://build.localhost/" },
        runtimeEnv: {
          RUNTIME_API_URL: "http://runtime.localhost/",
          HOST: "0.0.0.0",
          HOSTNAME: "wrong",
          PORT: "9999",
        },
      }
    );
    expect(
      JSON.parse(readFileSync(join(service, "install.json"), "utf-8"))
    ).toEqual({ cwd: realpathSync(service) });
    expect(
      JSON.parse(readFileSync(join(service, "build.json"), "utf-8"))
    ).toEqual({ cwd: realpathSync(service), build: "http://build.localhost/" });
    expect(daemon.dir).toBe(realpathSync(service));
    expect(daemon.env).toEqual({
      RUNTIME_API_URL: "http://runtime.localhost/",
      HOST: "127.0.0.1",
      HOSTNAME: "127.0.0.1",
      PORT: "45678",
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("implicit installation uses the nearest committed lockfile, not untracked service locks", async () => {
  const root = mkdtempSync(join(tmpdir(), "devver-process-workspace-"));
  try {
    const workspace = join(root, "packages");
    const service = join(workspace, "web");
    mkdirSync(service, { recursive: true });
    writeFileSync(join(root, "package-lock.json"), "{}");
    writeFileSync(join(workspace, "package-lock.json"), "{}");
    writeFileSync(
      join(service, "package.json"),
      JSON.stringify({ scripts: { dev: "node server.js" } })
    );
    commitFiles(root);
    writeFileSync(join(service, "package-lock.json"), "{}");
    const target = {
      worktree: root,
      directory: root,
      root: "packages/web",
      port: 45_678,
    };
    const implicit = await prepareRecorded({ run: "npm run dev" }, target);
    expect(
      implicit.commands.find(
        (command) =>
          command.command.endsWith("aube") || command.command === "npm"
      )?.options.cwd
    ).toBe(realpathSync(workspace));
    expect(implicit.daemon.dir).toBe(realpathSync(service));
    const explicit = await prepareRecorded(
      { install: "npm ci", run: "npm run dev" },
      target
    );
    expect(
      explicit.commands.find((command) => command.command === "npm")?.options
        .cwd
    ).toBe(realpathSync(service));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("process roots cannot escape the checkout directly or through symlinks", async () => {
  const root = mkdtempSync(join(tmpdir(), "devver-process-roots-"));
  const outside = mkdtempSync(join(tmpdir(), "devver-process-outside-"));
  try {
    symlinkSync(outside, join(root, "escape"));
    for (const serviceRoot of ["..", outside, "escape"]) {
      const failure = await preparationFailure(
        { run: "git --version" },
        { worktree: root, directory: root, root: serviceRoot, port: 45_678 }
      );
      expect(failure.message).toContain("inside the checkout");
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

test("public bindings cannot change loaders or fnox bootstrap settings", async () => {
  const root = mkdtempSync(join(tmpdir(), "devver-process-env-"));
  try {
    for (const name of [
      "NODE_OPTIONS",
      "LD_PRELOAD",
      "DYLD_INSERT_LIBRARIES",
      "FNOX_AGE_KEY",
      "PATH",
      "BASH_ENV",
      "npm_config_node_options",
    ]) {
      for (const phase of ["buildEnv", "runtimeEnv"]) {
        const failure = await preparationFailure(
          { run: "git --version" },
          {
            worktree: root,
            directory: root,
            port: 45_678,
            [phase]: { [name]: "untrusted" },
          }
        );
        expect(failure.message).toContain("unsafe environment variable");
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("fnox rejects imports, plaintext, file secrets, leases and bootstrap keys without exposing input", async () => {
  const root = mkdtempSync(join(tmpdir(), "devver-process-fnox-"));
  try {
    const ciphertext = Buffer.from(
      "age-encryption.org/v1\ncanary-ciphertext"
    ).toString("base64");
    const age = '[providers.age]\ntype="age"\nrecipients=["age1canary"]\n';
    for (const content of [
      `import=["outside.toml"]\n${age}`,
      `${age}[leases.test]\ntype="command"\n`,
      `${age}[secrets.APP_KEY]\nprovider="age"\nvalue="${ciphertext}"\nas_file=true\n`,
      `${age}[secrets.NODE_OPTIONS]\nprovider="age"\nvalue="${ciphertext}"\n`,
      `${age}[secrets.APP_KEY]\nprovider="age"\nvalue="plaintext-canary-do-not-render"\n`,
      '[providers.age]\ntype="plain"\n[secrets.APP_KEY]\nprovider="age"\nvalue="plaintext-canary-do-not-render"\n',
      'invalid = "plaintext-canary-do-not-render',
    ]) {
      writeFileSync(join(root, "fnox.toml"), content);
      const outcome = await preparationFailure(
        {
          run: "git --version",
          secrets: { provider: "fnox", config: "fnox.toml" },
        },
        { worktree: root, directory: root, port: 45_678 }
      );
      expect(outcome.message).toContain("age-only encrypted configuration");
      expect(outcome.message).not.toContain("plaintext-canary");
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("fnox identities must be provisioned outside the checkout without links or group access", async () => {
  const root = mkdtempSync(join(tmpdir(), "devver-fnox-identity-"));
  try {
    const checkout = join(root, "checkout");
    const identity = join(root, "identity");
    mkdirSync(checkout);
    mkdirSync(identity, { mode: 0o700 });
    writeFileSync(
      join(checkout, "fnox.toml"),
      '[providers.age]\ntype="age"\nrecipients=["age1canary"]\n[secrets]\n'
    );
    const recipe = {
      run: "git --version",
      secrets: { provider: "fnox", config: "fnox.toml" },
    } satisfies ProcessRecipe;
    const target = {
      worktree: checkout,
      directory: root,
      port: 45_678,
      fnoxConfigDirectory: identity,
    };
    expect((await preparationFailure(recipe, target)).message).toContain(
      "owner-only identity outside the checkout"
    );
    writeFileSync(
      join(identity, "age.txt"),
      "disposable-canary-not-a-real-key",
      { mode: 0o660 }
    );
    expect((await preparationFailure(recipe, target)).message).toContain(
      "owner-only identity outside the checkout"
    );
    chmodSync(join(identity, "age.txt"), 0o600);
    chmodSync(identity, 0o750);
    expect((await preparationFailure(recipe, target)).message).toContain(
      "owner-only identity outside the checkout"
    );
    chmodSync(identity, 0o700);
    const linked = join(root, "linked");
    mkdirSync(linked, { mode: 0o700 });
    symlinkSync(join(identity, "age.txt"), join(linked, "age.txt"));
    expect(
      (
        await preparationFailure(recipe, {
          ...target,
          fnoxConfigDirectory: linked,
        })
      ).message
    ).toContain("owner-only identity outside the checkout");
    const checkedInIdentity = join(checkout, "identity");
    mkdirSync(checkedInIdentity, { mode: 0o700 });
    writeFileSync(
      join(checkedInIdentity, "age.txt"),
      "disposable-canary-not-a-real-key",
      { mode: 0o600 }
    );
    expect(
      (
        await preparationFailure(recipe, {
          ...target,
          fnoxConfigDirectory: checkedInIdentity,
        })
      ).message
    ).toContain("owner-only identity outside the checkout");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
