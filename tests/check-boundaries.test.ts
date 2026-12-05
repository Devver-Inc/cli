import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { checkBoundaries } from "../scripts/check-boundaries";

function fixture(files: Record<string, string>, check: (root: string) => void) {
  const root = mkdtempSync(join(tmpdir(), "devver-boundaries-"));
  try {
    for (const [file, content] of Object.entries(files)) {
      const path = join(root, file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, content);
    }
    check(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("CLI core and infrastructure imports point inward", () => {
  fixture(
    {
      "packages/cli/src/core/project.ts": 'import "../infra/storage";',
      "packages/cli/src/infra/storage.ts": 'import "../cli/prompts";',
      "packages/cli/src/cli/prompts.ts": 'export const prompt = "yes";',
      "packages/cli/src/tui/app.tsx": 'import "../cli/prompts";',
    },
    (root) => {
      expect(checkBoundaries(root).toSorted()).toEqual(
        [
          "packages/cli/src/infra/storage.ts imports CLI presentation: packages/cli/src/cli/prompts.ts",
          "packages/cli/src/core/project.ts imports outside core: packages/cli/src/infra/storage.ts",
          "packages/cli/src/tui/app.tsx imports CLI commands: packages/cli/src/cli/prompts.ts",
        ].toSorted()
      );
    }
  );
});

test("checks imports, test fixtures and cycles rather than silently scanning zero files", () => {
  fixture({}, (root) => {
    expect(checkBoundaries(root)).toEqual([
      "No package source files were scanned",
    ]);
  });
  fixture(
    {
      "packages/foo/package.json":
        '{"name":"@test/foo","exports":{".":"./index.ts","./main":"./main.ts"}}',
      "packages/foo/index.ts": 'export { value } from "./src/value";',
      "packages/foo/main.ts": 'import "./src/value";',
      "packages/foo/src/value.ts": 'export const value = "foo";',
      "packages/foo/tests/fixture.ts": 'import "../index";',
      "tests/caller.ts":
        'import "../packages/foo/index"; await import("@test/foo/main");',
    },
    (root) => {
      expect(checkBoundaries(root)).toEqual([]);
    }
  );
  fixture(
    {
      "packages/foo/package.json":
        '{"name":"@test/foo","exports":{".":"./index.ts"}}',
      "packages/foo/index.ts": 'export { value } from "./src/value";',
      "packages/foo/extra.ts": 'export const extra = "extra";',
      "packages/foo/src/value.ts":
        'import "@test/foo"; export const value = "foo";',
      "packages/foo/tests/fixture.ts": 'export { value } from "../src/value";',
      "packages/bar/index.ts": 'await import("../foo/src/value");',
      "tests/caller.ts":
        'import "../packages/foo/src/value"; import "../packages/foo/tests/fixture"; import "../packages/foo/extra"; import "@test/foo/extra";',
      "scripts/a.ts": 'import "./b";',
      "scripts/b.ts": 'export { x } from "./a";',
    },
    (root) => {
      const errors = checkBoundaries(root).join("\n");
      expect(errors).toContain(
        "packages/foo/tests/fixture.ts imports private module"
      );
      expect(errors).toContain("packages/bar/index.ts imports private module");
      expect(errors).toContain("tests/caller.ts imports private module");
      expect(errors).toContain("tests/caller.ts imports test fixture");
      expect(errors).toContain(
        "tests/caller.ts imports private module packages/foo/extra.ts"
      );
      expect(errors).toContain(
        "tests/caller.ts imports unexported workspace module @test/foo/extra"
      );
      expect(errors).toMatch(
        /^Import cycle: packages\/foo\/(?:index\.ts -> packages\/foo\/src\/value\.ts -> packages\/foo\/index\.ts|src\/value\.ts -> packages\/foo\/index\.ts -> packages\/foo\/src\/value\.ts)$/mu
      );
      expect(errors).toMatch(
        /Import cycle: scripts\/(?:a\.ts -> scripts\/b\.ts -> scripts\/a\.ts|b\.ts -> scripts\/a\.ts -> scripts\/b\.ts)/u
      );
    }
  );
});
