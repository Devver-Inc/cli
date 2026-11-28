import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Schema } from "effect";

import {
  detectProject,
  readConfigFile,
  suggestedLocalConfig,
  writeConfigFile,
} from "../../../cli/config";
import {
  DeploymentSpecificationSchema,
  specificationOf,
  withDefaultIntent,
} from "../deployment/specification";
import { decodeDevverContent, processRecipeFrom } from "./config";

const respondedRecipe = (root: string) => {
  const content = readFileSync(join(root, ".devver.yaml"), "utf-8");
  return processRecipeFrom(decodeDevverContent(content).process);
};

test("the server accepts a process recipe written by CLI init", async () => {
  const root = mkdtempSync(join(tmpdir(), "devver-recipe-contract-"));
  try {
    writeFileSync(
      join(root, "package.json"),
      JSON.stringify({
        dependencies: { "@sveltejs/kit": "1", vite: "1" },
        scripts: { dev: "vite dev" },
      })
    );
    writeFileSync(join(root, "package-lock.json"), "{}");
    writeConfigFile(suggestedLocalConfig(await detectProject(root)), root);
    expect(respondedRecipe(root)).toEqual({ run: "npm run dev" });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the server accepts reviewed install, build and port overrides", async () => {
  const root = mkdtempSync(join(tmpdir(), "devver-recipe-contract-"));
  try {
    const recipe = {
      install: "npm ci",
      build: "npm run build",
      run: `npm run dev \${PORT}`,
    };
    writeConfigFile({ process: recipe }, root);
    expect(respondedRecipe(root)).toEqual(recipe);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a missing committed configuration resolves as the default static kind", () => {
  expect(specificationOf(null)).toEqual({ kind: "static" });
});

test("a committed static section pins its served directory", () => {
  expect(specificationOf("static:\n  directory: public\n")).toEqual({
    kind: "static",
    directory: "public",
  });
});

test("a committed process configuration resolves to the process kind", () => {
  expect(specificationOf("process:\n  run: npm run dev\n")).toEqual({
    kind: "process",
    run: "npm run dev",
  });
});

test("ambiguous committed configurations fail closed", () => {
  const rejected = specificationOf(
    "static:\n  directory: .\nprocess:\n  run: npm run dev\n"
  );
  expect(rejected instanceof Error && rejected.stage === "config").toBe(true);
  const customCommand = specificationOf("process:\n  run: echo hi; rm -rf /\n");
  expect(
    customCommand instanceof Error && customCommand.stage === "config"
  ).toBe(true);
});

test("single-service metadata normalizes dependencies and binding phases", () => {
  const deploymentId = "75758c56-340d-44a2-a709-a52066752456";
  const specification = specificationOf(`app: demo
service: frontend
root: apps/frontend
depends_on:
  - backend
  - service: docs
    deploymentId: ${deploymentId}
bindings:
  build:
    VITE_API_URL:
      service: backend
      output: url
      deploymentId: ${deploymentId}
process:
  run: npm run dev
`);
  expect(specification).toEqual({
    kind: "process",
    run: "npm run dev",
    root: "apps/frontend",
    intent: {
      app: "demo",
      service: "frontend",
      selector: "frontend",
      root: "apps/frontend",
      depends_on: [{ service: "backend" }, { service: "docs", deploymentId }],
      bindings: {
        build: {
          VITE_API_URL: { service: "backend", output: "url", deploymentId },
        },
        runtime: {},
      },
    },
  });
});

test("multi-service selection keeps independent roots and refuses ambiguous or missing selectors", () => {
  const content = `app: demo
services:
  frontend:
    root: apps/web
    process:
      run: npm run dev
  docs:
    root: packages/docs
    static:
      directory: public
`;
  expect(specificationOf(content)).toBeInstanceOf(Error);
  expect(specificationOf(content, "missing")).toBeInstanceOf(Error);
  expect(specificationOf(content, "constructor")).toBeInstanceOf(Error);
  expect(specificationOf(content, "docs")).toEqual({
    kind: "static",
    directory: "public",
    root: "packages/docs",
    intent: {
      app: "demo",
      service: "docs",
      selector: "docs",
      root: "packages/docs",
      depends_on: [],
      bindings: { build: {}, runtime: {} },
    },
  });
  expect(specificationOf(content, "frontend")).toMatchObject({
    root: "apps/web",
    kind: "process",
  });
  expect(
    specificationOf(
      "services:\n  backend:\n    process:\n      run: npm start\n"
    )
  ).toMatchObject({
    root: ".",
    intent: { service: "backend", selector: "backend", root: "." },
  });
});

test("new metadata defaults to the default service without changing frozen legacy specs", () => {
  expect(specificationOf("app: demo\nstatic: {}\n")).toEqual({
    kind: "static",
    root: ".",
    intent: {
      app: "demo",
      service: "default",
      selector: "default",
      root: ".",
      depends_on: [],
      bindings: { build: {}, runtime: {} },
    },
  });
  expect(
    specificationOf("process:\n  run: npm start\n", "other")
  ).toBeInstanceOf(Error);
  expect(
    Schema.decodeSync(DeploymentSpecificationSchema)({
      kind: "process",
      run: "npm start",
    })
  ).toEqual({ kind: "process", run: "npm start" });
});

test("default intent is opt-in and preserves existing intent identity", () => {
  const legacy = Schema.decodeSync(DeploymentSpecificationSchema)({
    kind: "static",
    root: "docs",
  });
  const augmented = withDefaultIntent(legacy);
  expect(legacy.intent).toBeUndefined();
  expect(augmented.intent).toEqual({
    service: "default",
    selector: "default",
    root: "docs",
    depends_on: [],
    bindings: { build: {}, runtime: {} },
  });
  expect(withDefaultIntent(augmented)).toBe(augmented);
  expect(withDefaultIntent({ kind: "static" }).intent?.root).toBe(".");
});

test.each([
  "root: ../outside\nstatic: {}",
  "root: /outside\nstatic: {}",
  "root: C:\\outside\nstatic: {}",
  "service: web\nbindngs: {}\nstatic: {}",
  "service: web\nprocess:\n  run: npm start\n  typo: true",
  "services: {}",
  "services:\n  web:\n    static: {}\n    unknown: true",
  "service: web\nbindings:\n  install: {}\nstatic: {}",
  "service: web\nbindings:\n  runtime:\n    PORT:\n      service: backend\n      output: url\nstatic: {}",
  "service: web\nbindings:\n  runtime:\n    API_URL:\n      service: backend\n      output: secret\nstatic: {}",
  "service: web\ndepends_on:\n  - service: backend\n    deploymentId: invalid\nstatic: {}",
])("invalid composition fails closed: %s", (content) => {
  expect(specificationOf(content)).toBeInstanceOf(Error);
});

test("CLI config writing and server parsing share named and multi-service contracts", () => {
  const root = mkdtempSync(join(tmpdir(), "devver-composition-contract-"));
  try {
    const config = {
      app: "demo",
      services: {
        web: { root: "apps/web", process: { run: "npm run dev" } },
        docs: { root: "docs", static: {} },
      },
    };
    writeConfigFile(config, root);
    const content = readFileSync(join(root, ".devver.yaml"), "utf-8");
    expect(readConfigFile(root)).toEqual(config);
    expect(specificationOf(content, "docs")).toMatchObject({
      root: "docs",
      intent: { service: "docs" },
    });
    writeConfigFile({ static: {} }, root);
    expect(readFileSync(join(root, ".devver.yaml"), "utf-8")).toBe(content);
    writeFileSync(
      join(root, ".devver.yaml"),
      "service: web\nbindngs: {}\nstatic: {}\n"
    );
    expect(() => readConfigFile(root)).toThrow("Invalid devver config");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("fnox specifications retain only an explicit safe config reference", () => {
  const content = `service: backend
process:
  run: npm start
  secrets:
    provider: fnox
    config: secrets/fnox.toml
`;
  expect(specificationOf(content)).toMatchObject({
    kind: "process",
    run: "npm start",
    root: ".",
    secrets: { provider: "fnox", config: "secrets/fnox.toml" },
  });
  expect(
    specificationOf(content.replace("secrets/fnox.toml", "../fnox.toml"))
  ).toBeInstanceOf(Error);
  expect(
    specificationOf(content.replace("    config: secrets/fnox.toml\n", ""))
  ).toBeInstanceOf(Error);
  expect(
    specificationOf(content.replace("provider: fnox", "provider: plaintext"))
  ).toBeInstanceOf(Error);
});
