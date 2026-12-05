import { lstatSync, watch } from "node:fs";
import type { Dirent, FSWatcher } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";

import { Data, Stream } from "effect";

export class WatchError extends Data.TaggedError("WatchError")<{
  message: string;
}> {}

const DEFAULT_IDLE_MILLISECONDS = 300;
const MAX_PENDING_MILLISECONDS = 1000;

export interface DirectoryWatchOptions {
  readonly root: string;
  readonly ignored: (relativeDirectory: string) => boolean;
  readonly idleMilliseconds?: number;
}

interface WatcherState {
  readonly root: string;
  readonly ignored: (relativeDirectory: string) => boolean;
  readonly idleMilliseconds: number;
  readonly watchers: Map<string, FSWatcher>;
  readonly pending: Set<string>;
  readonly batches: (readonly string[])[];
  timer: ReturnType<typeof setTimeout> | undefined;
  firstPendingAt: number | undefined;
  notify: (() => void) | undefined;
  closed: boolean;
  failed: string | undefined;
}

const flush = (state: WatcherState) => {
  if (state.timer !== undefined) {
    clearTimeout(state.timer);
  }
  state.timer = undefined;
  state.firstPendingAt = undefined;
  const batch = [...state.pending];
  state.pending.clear();
  state.batches.push(batch);
  const { notify } = state;
  state.notify = undefined;
  notify?.();
};

const record = (state: WatcherState, relativePath: string) => {
  const now = Date.now();
  if (state.pending.size === 0) {
    state.firstPendingAt = now;
  }
  state.pending.add(relativePath);
  if (
    state.firstPendingAt !== undefined &&
    now - state.firstPendingAt >= MAX_PENDING_MILLISECONDS
  ) {
    flush(state);
    return;
  }
  if (state.timer !== undefined) {
    clearTimeout(state.timer);
  }
  state.timer = setTimeout(() => {
    flush(state);
  }, state.idleMilliseconds);
};

const fail = (state: WatcherState, message: string) => {
  state.failed = message;
  const { notify } = state;
  state.notify = undefined;
  notify?.();
};

const dropWatcher = (state: WatcherState, relativeDirectory: string) => {
  const watcher = state.watchers.get(relativeDirectory);
  if (watcher !== undefined) {
    state.watchers.delete(relativeDirectory);
    watcher.close();
  }
};

const dropUnder = (state: WatcherState, relativePath: string) => {
  const prefix = `${relativePath}/`;
  for (const key of state.watchers.keys()) {
    if (key === relativePath || key.startsWith(prefix)) {
      dropWatcher(state, key);
    }
  }
};

const addTree = async (state: WatcherState, relativeDirectory: string) => {
  if (state.closed || state.ignored(relativeDirectory)) {
    return;
  }
  if (state.watchers.has(relativeDirectory)) {
    return;
  }
  const directory = join(state.root, relativeDirectory);
  let watcher: FSWatcher;
  try {
    watcher = watch(directory);
  } catch {
    if (relativeDirectory === "") {
      fail(state, `Could not watch ${state.root}`);
    }
    return;
  }
  state.watchers.set(relativeDirectory, watcher);
  watcher.on("change", (eventType, filename) => {
    if (state.closed) {
      return;
    }
    const name = filename === null ? "" : filename.toString();
    if (name === "") {
      record(state, relativeDirectory);
      return;
    }
    const relativePath =
      relativeDirectory === "" ? name : `${relativeDirectory}/${name}`;
    record(state, relativePath);
    if (eventType !== "rename") {
      return;
    }
    let isDirectory = false;
    try {
      isDirectory = lstatSync(join(state.root, relativePath)).isDirectory();
    } catch {
      isDirectory = false;
    }
    if (isDirectory) {
      void addTree(state, relativePath);
    } else {
      dropUnder(state, relativePath);
    }
  });
  watcher.on("error", () => {
    dropWatcher(state, relativeDirectory);
    if (relativeDirectory === "") {
      fail(state, `Could not watch ${state.root}`);
    }
  });
  let entries: Dirent[];
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      await addTree(
        state,
        relativeDirectory === ""
          ? entry.name
          : `${relativeDirectory}/${entry.name}`
      );
    }
  }
};

const closeAll = (state: WatcherState) => {
  state.closed = true;
  for (const watcher of state.watchers.values()) {
    watcher.close();
  }
  state.watchers.clear();
  if (state.timer !== undefined) {
    clearTimeout(state.timer);
    state.timer = undefined;
  }
};

const iteratorOf = (options: DirectoryWatchOptions) => {
  const state: WatcherState = {
    root: options.root,
    ignored: options.ignored,
    idleMilliseconds: options.idleMilliseconds ?? DEFAULT_IDLE_MILLISECONDS,
    watchers: new Map(),
    pending: new Set(),
    batches: [],
    timer: undefined,
    firstPendingAt: undefined,
    notify: undefined,
    closed: false,
    failed: undefined,
  };
  const started = addTree(state, "");
  const iterator: AsyncIterator<readonly string[]> = {
    next: async () => {
      await started;
      for (;;) {
        const batch = state.batches.shift();
        if (batch !== undefined) {
          return { done: false as const, value: batch };
        }
        if (state.failed !== undefined) {
          throw new WatchError({ message: state.failed });
        }
        if (state.closed) {
          return { done: true as const, value: undefined };
        }
        await new Promise<void>((resolve) => {
          state.notify = resolve;
          if (state.closed || state.failed !== undefined) {
            resolve();
          }
        });
      }
    },
    return: async () => {
      closeAll(state);
      const { notify } = state;
      state.notify = undefined;
      notify?.();
      return { done: true as const, value: undefined };
    },
  };
  return {
    ...iterator,
    [Symbol.asyncIterator]() {
      return iterator;
    },
  };
};

export const watchDirectories = (
  options: DirectoryWatchOptions
): Stream.Stream<readonly string[], WatchError> =>
  Stream.fromAsyncIterable(
    {
      [Symbol.asyncIterator]: () => iteratorOf(options),
    },
    (error) =>
      error instanceof WatchError
        ? error
        : new WatchError({ message: "Watching a directory failed" })
  );
