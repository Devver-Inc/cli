import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { watchDirectories } from "@devver-inc/cli";
import { Effect, Fiber, Stream } from "effect";

const sleep = async (milliseconds: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, milliseconds);
  });

const seen = (
  batches: (readonly string[])[],
  predicate: (batch: readonly string[]) => boolean
) => batches.some(predicate);

const waitFor = async (
  batches: (readonly string[])[],
  predicate: (batch: readonly string[]) => boolean,
  timeout = 5000
) => {
  const deadline = Date.now() + timeout;
  while (!seen(batches, predicate)) {
    if (Date.now() > deadline) {
      throw new Error("Timed out waiting for a watched change batch");
    }
    await sleep(50);
  }
};

const changeUntilSeen = async (
  batches: (readonly string[])[],
  expectedPath: string,
  change: () => void,
  timeout = 5000
) => {
  const deadline = Date.now() + timeout;
  while (!seen(batches, (batch) => batch.includes(expectedPath))) {
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${expectedPath}`);
    }
    change();
    await sleep(200);
  }
};

const watchInto = (
  batches: (readonly string[])[],
  root: string,
  ignored: (relativeDirectory: string) => boolean
) =>
  Effect.runFork(
    watchDirectories({ root, ignored }).pipe(
      Stream.runForEach((batch) => Effect.sync(() => batches.push(batch)))
    )
  );

test("watchDirectories debounces bursts into one batch and skips ignored directories", async () => {
  const root = mkdtempSync(join(tmpdir(), "devver-watch-"));
  try {
    mkdirSync(join(root, "src"));
    mkdirSync(join(root, "node_modules"));
    writeFileSync(join(root, ".devver.yaml"), "static: {}\n");
    writeFileSync(join(root, "src", "index.ts"), "export {}\n");
    writeFileSync(join(root, "node_modules", "package.json"), "{}\n");
    const batches: (readonly string[])[] = [];
    const fiber = watchInto(
      batches,
      root,
      (relativeDirectory) => relativeDirectory === "node_modules"
    );
    try {
      await changeUntilSeen(batches, "src/index.ts", () => {
        writeFileSync(join(root, "src", "index.ts"), "export const one = 1\n");
      });
      batches.length = 0;
      writeFileSync(
        join(root, ".devver.yaml"),
        "static: { directory: assets }\n"
      );
      writeFileSync(join(root, "src", "index.ts"), "export const two = 2\n");
      await waitFor(
        batches,
        (batch) =>
          batch.includes(".devver.yaml") && batch.includes("src/index.ts"),
        2000
      );
      expect(
        batches.filter(
          (batch) =>
            batch.includes(".devver.yaml") || batch.includes("src/index.ts")
        )
      ).toHaveLength(1);
      writeFileSync(join(root, "node_modules", "skipped.json"), "{}\n");
      await sleep(700);
      expect(batches).toHaveLength(1);
    } finally {
      await Effect.runPromise(Fiber.interrupt(fiber));
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 20_000);

test("watchDirectories watches directories created while watching and keeps running after a deletion", async () => {
  const root = mkdtempSync(join(tmpdir(), "devver-watch-"));
  try {
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "src", "index.ts"), "export {}\n");
    const batches: (readonly string[])[] = [];
    const fiber = watchInto(batches, root, () => false);
    try {
      await changeUntilSeen(batches, "src/index.ts", () => {
        writeFileSync(join(root, "src", "index.ts"), "export const a = 1\n");
      });
      batches.length = 0;
      mkdirSync(join(root, "created"));
      await changeUntilSeen(batches, "created/nested.txt", () => {
        writeFileSync(join(root, "created", "nested.txt"), "first\n");
      });
      batches.length = 0;
      rmSync(join(root, "created"), { recursive: true, force: true });
      await waitFor(batches, (batch) => batch.includes("created"), 2000);
      batches.length = 0;
      await changeUntilSeen(batches, "src/index.ts", () => {
        writeFileSync(join(root, "src", "index.ts"), "export const b = 2\n");
      });
    } finally {
      await Effect.runPromise(Fiber.interrupt(fiber));
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 20_000);
