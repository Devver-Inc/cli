import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import pkg from "../package.json";

const repo = join(import.meta.dir, "..");

test("compiled standalone entrypoints run even when import.meta.main is false", async () => {
  const root = mkdtempSync(join(tmpdir(), "devver-entry-"));
  try {
    for (const [source, name, args, expected] of [
      [
        "packages/cli/src/cli/index.ts",
        "devver",
        ["--version"],
        `devver v${pkg.version}`,
      ],
      [
        "packages/server/src/main.ts",
        "devver-server",
        [],
        "Usage: devver-server",
      ],
    ] as const) {
      const outfile = join(root, name);
      const built = Bun.spawnSync(
        [
          "bun",
          "build",
          "--compile",
          source,
          "--outfile",
          outfile,
          "--define",
          "import.meta.main=false",
          "--define",
          "DEVVER_STANDALONE_ENTRY=true",
          "--define",
          "DEVVER_NODE_SQLITE=false",
          "--define",
          'process.env.OPENTUI_LIBC="glibc"',
          "--minify-syntax",
          "--external=@effect/sql-sqlite-node/SqliteClient",
        ],
        { cwd: repo, stdout: "pipe", stderr: "pipe" }
      );
      expect(built.exitCode, built.stderr.toString()).toBe(0);
      const executable = existsSync(`${outfile}.exe`)
        ? `${outfile}.exe`
        : outfile;
      const invocation = Bun.spawnSync([executable, ...args], {
        stdout: "pipe",
        stderr: "pipe",
        timeout: 5000,
      });
      expect(
        invocation.stdout.toString() + invocation.stderr.toString()
      ).toContain(expected);
      if (name === "devver") {
        const help = Bun.spawnSync([executable, "--help"], {
          stdout: "pipe",
          stderr: "pipe",
          timeout: 5000,
        });
        expect(help.exitCode, help.stderr.toString()).toBe(0);
        expect(help.stdout.toString()).toContain("devver <subcommand> [flags]");
        expect(help.stderr.toString()).toBe("");
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);
