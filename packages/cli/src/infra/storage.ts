import { join } from "node:path";

import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { Effect, FileSystem, Layer, ManagedRuntime } from "effect";
import { KeyValueStore } from "effect/persistence";

import { Global } from "./global";

const directory = join(Global.Path.data, "cli-state");

const runtime = ManagedRuntime.make(
  Layer.unwrap(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      yield* fs.makeDirectory(directory, { recursive: true, mode: 0o700 });
      return KeyValueStore.layerFileSystem(directory);
    })
  ).pipe(Layer.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer)))
);
const storage = await runtime.runPromise(KeyValueStore.KeyValueStore);

async function write(filePath: string, contents: string): Promise<void> {
  await runtime.runPromise(storage.set(filePath, contents));
}

async function readToString(filePath: string): Promise<string> {
  const value = await runtime.runPromise(storage.get(filePath));
  if (value === undefined) {
    throw new Error(`CLI state at '${filePath}' does not exist`);
  }
  return value;
}

async function deleteFile(filePath: string): Promise<void> {
  await runtime.runPromise(storage.remove(filePath));
}

async function fileExists(filePath: string): Promise<boolean> {
  return runtime.runPromise(storage.has(filePath));
}

export const Storage = {
  write,
  readToString,
  deleteFile,
  fileExists,
};
