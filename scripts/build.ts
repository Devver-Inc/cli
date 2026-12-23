#!/usr/bin/env bun

import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";

import pkg from "../package.json";
import { buildDefines } from "./stamp";
import { packageStaticTools } from "./static-tools";

const config: Bun.BuildConfig = {
  entrypoints: ["./packages/cli/src/cli/standalone.ts"],
  compile: { outfile: "devver" },
  define: {
    ...buildDefines("standalone"),
    DEVVER_STANDALONE_ENTRY: "true",
    DEVVER_NODE_SQLITE: "false",
    "process.env.OPENTUI_LIBC": JSON.stringify("glibc"),
  },
  external: ["@effect/sql-sqlite-node/SqliteClient"],
};
const result = await Bun.build(config);

if (!result.success) {
  console.error("Build failed:");
  for (const log of result.logs) {
    console.error(log);
  }
  process.exit(1);
}

rmSync("servers", { recursive: true, force: true });
mkdirSync(`servers/${pkg.version}`, { recursive: true });
await packageStaticTools(`servers/${pkg.version}`);
if (process.platform === "win32") {
  copyFileSync("devver.exe", `servers/${pkg.version}/devver-server.exe`);
} else {
  writeFileSync(
    `servers/${pkg.version}/devver-server`,
    readFileSync(new URL("standalone-server.sh", import.meta.url)),
    { mode: 0o755 }
  );
}

console.log(
  `Built devver and servers/${pkg.version}/devver-server (version ${pkg.version})`
);
