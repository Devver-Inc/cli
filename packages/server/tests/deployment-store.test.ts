import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { chmodSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Effect, Exit } from "effect";

import { openDeploymentStore } from "../deployments";

type Store = Effect.Success<ReturnType<typeof openDeploymentStore>>;
type Intent = Parameters<Store["resolveComposition"]>[0]["intent"];

const intentFor = (service: string, app?: string): Intent => ({
  service,
  app,
  root: ".",
  selector: service,
  depends_on: [],
  bindings: { build: {}, runtime: {} },
});
const deploymentUrl = (deploymentId: string) =>
  `http://${deploymentId}.localhost`;
const recordDeployment = Effect.fnUntraced(function* (
  store: Store,
  repositoryId: string,
  deploymentId: string = randomUUID(),
  serviceSelector?: string
) {
  yield* store.record({
    deploymentId,
    repositoryId,
    commit: "1".repeat(40),
    parentDeploymentId: null,
    secondParentDeploymentId: null,
    worktree: `/worktrees/${deploymentId}`,
    source: null,
    lifecycle: "workflow",
    serviceSelector,
  });
  return deploymentId;
});
const resolve = (
  store: Store,
  deploymentId: string,
  repositoryId: string,
  intent: Intent
) =>
  store.resolveComposition(
    { deploymentId, repositoryId, repositoryName: "checkout", intent },
    deploymentUrl
  );

const withStore = async <E>(
  run: (store: Store, path: string) => Effect.Effect<void, E>
) => {
  const root = mkdtempSync(join(tmpdir(), "devver-composition-"));
  try {
    const path = join(root, "deployments.sqlite");
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const store = yield* openDeploymentStore(path);
          yield* run(store, path);
        })
      )
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

test("legacy deployment tables migrate and never read as workflow-created", async () => {
  if (process.platform === "win32") {
    return;
  }
  const root = mkdtempSync(join(tmpdir(), "devver-store-"));
  const path = join(root, "deployments.sqlite");
  try {
    const legacy = new Database(path);
    legacy.run(`CREATE TABLE deployments (
      deploymentId TEXT PRIMARY KEY NOT NULL,
      repositoryId TEXT NOT NULL,
      commitSha TEXT NOT NULL,
      parentDeploymentId TEXT REFERENCES deployments(deploymentId),
      worktree TEXT NOT NULL,
      status TEXT NOT NULL,
      stage TEXT,
      createdAt TEXT NOT NULL
    ) STRICT`);
    legacy
      .query(
        "INSERT INTO deployments (deploymentId, repositoryId, commitSha, parentDeploymentId, worktree, status, stage, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
      )
      .run(
        "63227492-7164-489e-b8d2-1e5c342f4f38",
        "a".repeat(64),
        "1".repeat(40),
        null,
        join(root, "worktrees", "63227492-7164-489e-b8d2-1e5c342f4f38"),
        "preparing",
        null,
        new Date().toISOString()
      );
    legacy.close();
    chmodSync(path, 0o600);
    chmodSync(root, 0o700);

    const persisted = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const store = yield* openDeploymentStore(path);
          const { deployments, unreadable } = yield* store.list;
          return { deployments, unreadable };
        })
      )
    );
    const { deployments, unreadable } = persisted;
    expect(unreadable).toBe(0);
    expect(deployments).toHaveLength(1);
    const [row] = deployments;
    expect(
      row?.status === "preparing" &&
        row.lifecycle === "inline" &&
        row.source === null &&
        row.displayName === null &&
        row.secondParentDeploymentId === null
    ).toBe(true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("composition pins the newest ready producer, explicit overrides, and immutable replay survives reopen", async () => {
  await withStore((store, path) =>
    Effect.gen(function* () {
      const repositoryId = "a".repeat(64);
      const backend = intentFor("backend", "shared");
      const first = yield* recordDeployment(store, repositoryId);
      const initial = yield* resolve(store, first, repositoryId, backend);
      yield* store.markReady(first);
      const second = yield* recordDeployment(store, repositoryId);
      yield* resolve(store, second, repositoryId, backend);
      yield* store.markReady(second);
      const preparing = yield* recordDeployment(store, repositoryId);
      yield* resolve(store, preparing, repositoryId, backend);
      const db = new Database(path);
      db.query(
        "UPDATE deployments SET createdAt = ? WHERE deploymentId = ?"
      ).run("2020-01-01", first);
      db.query(
        "UPDATE deployments SET createdAt = ? WHERE deploymentId = ?"
      ).run("2021-01-01", second);
      db.close();
      const consumer = yield* recordDeployment(store, repositoryId);
      const frontend: Intent = {
        ...intentFor("frontend", "shared"),
        bindings: {
          build: { API_URL: { service: "backend", output: "url" } },
          runtime: { SERVER_URL: { service: "backend", output: "url" } },
        },
      };
      const snapshot = yield* resolve(store, consumer, repositoryId, frontend);
      expect(snapshot.pins).toEqual([
        { service: "backend", deploymentId: second },
      ]);
      expect(snapshot.build).toEqual({ API_URL: deploymentUrl(second) });
      expect(snapshot.runtime).toEqual({ SERVER_URL: deploymentUrl(second) });
      expect(snapshot.appId).toBe(initial.appId);
      yield* store.markDegraded(second, "readiness");
      expect(
        yield* store.resolveComposition(
          {
            deploymentId: consumer,
            repositoryId,
            repositoryName: "changed",
            intent: intentFor("different", "different"),
          },
          () => "changed"
        )
      ).toEqual(snapshot);
      yield* Effect.scoped(
        Effect.gen(function* () {
          const reopened = yield* openDeploymentStore(path);
          expect(yield* reopened.readComposition(consumer)).toEqual(snapshot);
          expect(
            yield* resolve(reopened, consumer, repositoryId, frontend)
          ).toEqual(snapshot);
        })
      );
      const pinned = yield* recordDeployment(store, repositoryId);
      const explicit: Intent = {
        ...frontend,
        depends_on: [{ service: "backend", deploymentId: first }],
      };
      expect(
        (yield* resolve(store, pinned, repositoryId, explicit)).pins
      ).toEqual([{ service: "backend", deploymentId: first }]);
      expect(yield* store.listApps).toHaveLength(1);
      expect(yield* store.listServices).toHaveLength(2);
    })
  );
});

test("creation ties use descending deployment IDs and shared apps accept other repositories", async () => {
  await withStore((store, path) =>
    Effect.gen(function* () {
      const repositoryId = "a".repeat(64);
      const lower = "11111111-1111-4111-8111-111111111111";
      const higher = "22222222-2222-4222-8222-222222222222";
      for (const deploymentId of [higher, lower]) {
        yield* recordDeployment(store, repositoryId, deploymentId);
        yield* resolve(
          store,
          deploymentId,
          repositoryId,
          intentFor("backend", "shared")
        );
        yield* store.markReady(deploymentId);
      }
      const db = new Database(path);
      db.query("UPDATE deployments SET createdAt = ?").run("2020-01-01");
      db.close();
      const otherRepository = "b".repeat(64);
      const consumer = yield* recordDeployment(store, otherRepository);
      expect(
        (yield* resolve(store, consumer, otherRepository, {
          ...intentFor("frontend", "shared"),
          depends_on: [{ service: "backend" }],
        })).pins
      ).toEqual([{ service: "backend", deploymentId: higher }]);
      expect(yield* store.listApps).toHaveLength(1);
      expect(yield* store.listServices).toHaveLength(2);
    })
  );
});

test("missing dependencies and source collisions roll back membership and pins", async () => {
  await withStore((store) =>
    Effect.gen(function* () {
      const repositoryId = "a".repeat(64);
      const missing = yield* recordDeployment(store, repositoryId);
      expect(
        Exit.isFailure(
          yield* Effect.exit(
            resolve(store, missing, repositoryId, {
              ...intentFor("frontend", "shared"),
              depends_on: [{ service: "backend" }],
            })
          )
        )
      ).toBe(true);
      expect(yield* store.listApps).toEqual([]);
      expect(yield* store.listServices).toEqual([]);
      expect(yield* store.readComposition(missing)).toBeUndefined();
      const producer = yield* recordDeployment(store, repositoryId);
      yield* resolve(
        store,
        producer,
        repositoryId,
        intentFor("backend", "shared")
      );
      yield* store.markReady(producer);
      const otherRepository = "b".repeat(64);
      const collision = yield* recordDeployment(store, otherRepository);
      expect(
        Exit.isFailure(
          yield* Effect.exit(
            resolve(
              store,
              collision,
              otherRepository,
              intentFor("backend", "shared")
            )
          )
        )
      ).toBe(true);
      expect(yield* store.listServices).toHaveLength(1);
      const partial = yield* recordDeployment(store, repositoryId);
      expect(
        Exit.isFailure(
          yield* Effect.exit(
            resolve(store, partial, repositoryId, {
              ...intentFor("consumer", "shared"),
              depends_on: [{ service: "backend" }, { service: "missing" }],
            })
          )
        )
      ).toBe(true);
      yield* store.assertRemovable(producer);
      const explicitMissing = yield* recordDeployment(store, repositoryId);
      expect(
        Exit.isFailure(
          yield* Effect.exit(
            resolve(store, explicitMissing, repositoryId, {
              ...intentFor("consumer", "shared"),
              depends_on: [{ service: "backend", deploymentId: collision }],
            })
          )
        )
      ).toBe(true);
      expect(yield* store.listServices).toHaveLength(1);
    })
  );
});

test("default apps stay repository-specific, service reassignment preserves history, and empty apps retire", async () => {
  await withStore((store) =>
    Effect.gen(function* () {
      const a = "a".repeat(64);
      const b = "b".repeat(64);
      const first = yield* recordDeployment(store, a);
      const original = yield* resolve(store, first, a, intentFor("web"));
      const repeated = yield* recordDeployment(store, a);
      expect((yield* resolve(store, repeated, a, intentFor("web"))).appId).toBe(
        original.appId
      );
      const second = yield* recordDeployment(store, b);
      const other = yield* resolve(store, second, b, intentFor("web"));
      expect(other.appId).not.toBe(original.appId);
      expect(other.appName).not.toBe(original.appName);
      expect(yield* store.listApps).toHaveLength(2);
      const moved = yield* recordDeployment(store, a);
      const reassigned = yield* resolve(store, moved, a, {
        ...intentFor("renamed", "shared"),
        selector: "web",
      });
      expect(reassigned.serviceId).toBe(original.serviceId);
      expect(reassigned.appId).not.toBe(original.appId);
      expect(yield* store.readComposition(first)).toEqual(original);
      expect(yield* store.listApps).toHaveLength(2);
      yield* store.markDegraded(second, "readiness");
      expect(yield* store.listApps).toHaveLength(2);
      yield* store.removeService(other.serviceId);
      expect(yield* store.listApps).toHaveLength(1);
      expect(yield* store.readComposition(second)).toEqual(other);
      expect(yield* store.read(second)).toBeDefined();
    })
  );
});

test("pins protect producers through cleanup, and removal excludes new acquisitions", async () => {
  await withStore((store) =>
    Effect.gen(function* () {
      const repositoryId = "a".repeat(64);
      const producer = yield* recordDeployment(store, repositoryId);
      const backend = yield* resolve(
        store,
        producer,
        repositoryId,
        intentFor("backend", "shared")
      );
      yield* store.markReady(producer);
      const consumer = yield* recordDeployment(store, repositoryId);
      const frontend = yield* resolve(store, consumer, repositoryId, {
        ...intentFor("frontend", "shared"),
        depends_on: [{ service: "backend" }],
      });
      expect(
        Exit.isFailure(yield* Effect.exit(store.beginRemoval(producer)))
      ).toBe(true);
      expect(
        Exit.isFailure(
          yield* Effect.exit(store.removeService(backend.serviceId))
        )
      ).toBe(true);
      yield* store.beginRemoval(consumer);
      expect(
        Exit.isFailure(yield* Effect.exit(store.beginRemoval(producer)))
      ).toBe(true);
      yield* store.finishRemoval(consumer);
      yield* store.finishRemoval(consumer);
      yield* store.removeService(frontend.serviceId);
      yield* store.beginRemoval(producer);
      const late = yield* recordDeployment(store, repositoryId);
      expect(
        Exit.isFailure(
          yield* Effect.exit(
            resolve(store, late, repositoryId, {
              ...intentFor("late", "shared"),
              depends_on: [{ service: "backend", deploymentId: producer }],
            })
          )
        )
      ).toBe(true);
      expect(
        Exit.isFailure(
          yield* Effect.exit(store.removeService(backend.serviceId))
        )
      ).toBe(true);
      yield* store.finishRemoval(producer);
      yield* store.removeService(backend.serviceId);
      expect(yield* store.listServices).toEqual([]);
      expect(yield* store.listApps).toEqual([]);
      expect(yield* store.readComposition(consumer)).toEqual(frontend);
    })
  );
});

test("service identity detects cycles through older pinned deployment versions", async () => {
  await withStore((store) =>
    Effect.gen(function* () {
      const repositoryId = "a".repeat(64);
      const oldFrontend = yield* recordDeployment(store, repositoryId);
      yield* resolve(
        store,
        oldFrontend,
        repositoryId,
        intentFor("frontend", "shared")
      );
      yield* store.markReady(oldFrontend);
      const backend = yield* recordDeployment(store, repositoryId);
      yield* resolve(store, backend, repositoryId, {
        ...intentFor("backend", "shared"),
        depends_on: [{ service: "frontend", deploymentId: oldFrontend }],
      });
      yield* store.markReady(backend);
      const newFrontend = yield* recordDeployment(store, repositoryId);
      expect(
        Exit.isFailure(
          yield* Effect.exit(
            resolve(store, newFrontend, repositoryId, {
              ...intentFor("frontend", "shared"),
              depends_on: [{ service: "backend", deploymentId: backend }],
            })
          )
        )
      ).toBe(true);
      expect(yield* store.readComposition(newFrontend)).toBeUndefined();
      const self = yield* recordDeployment(store, repositoryId);
      expect(
        Exit.isFailure(
          yield* Effect.exit(
            resolve(store, self, repositoryId, {
              ...intentFor("frontend", "shared"),
              depends_on: [{ service: "frontend", deploymentId: oldFrontend }],
            })
          )
        )
      ).toBe(true);
      yield* store.assertRemovable(backend);
      expect(
        Exit.isFailure(yield* Effect.exit(store.assertRemovable(oldFrontend)))
      ).toBe(true);
    })
  );
});

test("removal checkpoints survive reopen without exposing workloads for restoration", async () => {
  await withStore((store, path) =>
    Effect.gen(function* () {
      const repositoryId = "a".repeat(64);
      const deploymentId = yield* recordDeployment(store, repositoryId);
      const intent = intentFor("web");
      const snapshot = yield* resolve(
        store,
        deploymentId,
        repositoryId,
        intent
      );
      yield* store.recordSpecification(deploymentId, { kind: "static" });
      yield* store.markReady(deploymentId);
      yield* store.beginRemoval(deploymentId);
      expect((yield* store.list).deployments).toEqual([]);
      expect(
        Exit.isFailure(
          yield* Effect.exit(resolve(store, deploymentId, repositoryId, intent))
        )
      ).toBe(true);
      yield* Effect.scoped(
        Effect.gen(function* () {
          const reopened = yield* openDeploymentStore(path);
          expect(
            (yield* reopened.pendingRemovals).map((entry) => entry.deploymentId)
          ).toEqual([deploymentId]);
          yield* reopened.finishRemoval(deploymentId);
          expect(yield* reopened.pendingRemovals).toEqual([]);
          expect(yield* reopened.read(deploymentId)).toBeUndefined();
          expect((yield* reopened.list).deployments).toEqual([]);
          expect(yield* reopened.readComposition(deploymentId)).toEqual(
            snapshot
          );
          expect(yield* reopened.readSpecification(deploymentId)).toEqual({
            kind: "static",
          });
        })
      );
    })
  );
});

test("producer removal and consumer pin acquisition cannot both succeed", async () => {
  await withStore((store) =>
    Effect.gen(function* () {
      const repositoryId = "a".repeat(64);
      const producer = yield* recordDeployment(store, repositoryId);
      yield* resolve(
        store,
        producer,
        repositoryId,
        intentFor("backend", "shared")
      );
      yield* store.markReady(producer);
      const consumer = yield* recordDeployment(store, repositoryId);
      const [acquisition, removal] = yield* Effect.all(
        [
          Effect.exit(
            resolve(store, consumer, repositoryId, {
              ...intentFor("frontend", "shared"),
              depends_on: [{ service: "backend" }],
            })
          ),
          Effect.exit(store.beginRemoval(producer)),
        ],
        { concurrency: "unbounded" }
      );
      expect(
        Number(Exit.isSuccess(acquisition)) + Number(Exit.isSuccess(removal))
      ).toBe(1);
      if (Exit.isSuccess(acquisition)) {
        expect(
          Exit.isFailure(yield* Effect.exit(store.beginRemoval(producer)))
        ).toBe(true);
        yield* store.releaseConnections(consumer);
        yield* store.releaseConnections(consumer);
        yield* store.beginRemoval(producer);
      } else {
        expect(yield* store.readComposition(consumer)).toBeUndefined();
      }
    })
  );
});

test("binding boundaries reject reserved and loader variables without creating registry state", async () => {
  await withStore((store) =>
    Effect.gen(function* () {
      const repositoryId = "a".repeat(64);
      for (const key of [
        "HOST",
        "HOSTNAME",
        "PORT",
        "NODE_OPTIONS",
        "NODE_PATH",
        "LD_PRELOAD",
        "BASH_ENV",
        "DYLD_INSERT_LIBRARIES",
        "PATH",
      ]) {
        const deploymentId = yield* recordDeployment(store, repositoryId);
        expect(
          Exit.isFailure(
            yield* Effect.exit(
              resolve(store, deploymentId, repositoryId, {
                ...intentFor("web"),
                bindings: {
                  build: { [key]: { service: "backend", output: "url" } },
                  runtime: {},
                },
              })
            )
          )
        ).toBe(true);
        expect(yield* store.readComposition(deploymentId)).toBeUndefined();
      }
      expect(yield* store.listApps).toEqual([]);
      expect(yield* store.listServices).toEqual([]);
      const selected = yield* recordDeployment(
        store,
        repositoryId,
        randomUUID(),
        "frontend"
      );
      expect((yield* store.read(selected))?.serviceSelector).toBe("frontend");
      const legacy = yield* recordDeployment(store, repositoryId);
      expect(yield* store.read(legacy)).not.toHaveProperty("serviceSelector");
      expect((yield* store.list).unreadable).toBe(0);
    })
  );
});

test("specifications survive reopen and conflicting writes cannot replace the first record", async () => {
  const root = mkdtempSync(join(tmpdir(), "devver-specification-"));
  const path = join(root, "deployments.sqlite");
  const deploymentId = "63227492-7164-489e-b8d2-1e5c342f4f38";
  const specification = {
    kind: "process",
    run: "node server.mjs",
  } as const;
  try {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const store = yield* openDeploymentStore(path);
          yield* store.record({
            deploymentId,
            repositoryId: "a".repeat(64),
            commit: "1".repeat(40),
            parentDeploymentId: null,
            secondParentDeploymentId: null,
            worktree: join(root, "worktrees", deploymentId),
            source: null,
            lifecycle: "workflow",
          });
          expect(yield* store.readSpecification(deploymentId)).toBeUndefined();
          expect(
            yield* store.recordSpecification(deploymentId, specification)
          ).toEqual(specification);
        })
      )
    );
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const store = yield* openDeploymentStore(path);
          expect(
            yield* store.recordSpecification(deploymentId, { kind: "static" })
          ).toEqual(specification);
          expect(yield* store.readSpecification(deploymentId)).toEqual(
            specification
          );
        })
      )
    );
    for (const [version, content] of [
      [2, JSON.stringify(specification)],
      [1, "not JSON"],
      [1, JSON.stringify({ kind: "unknown" })],
    ] as const) {
      const db = new Database(path);
      db.query(
        "UPDATE deployment_specifications SET version = ?, specification = ? WHERE deploymentId = ?"
      ).run(version, content, deploymentId);
      db.close();
      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const store = yield* openDeploymentStore(path);
            expect(
              Exit.isFailure(
                yield* Effect.exit(store.readSpecification(deploymentId))
              )
            ).toBe(true);
            expect(
              Exit.isFailure(
                yield* Effect.exit(
                  store.recordSpecification(deploymentId, { kind: "static" })
                )
              )
            ).toBe(true);
          })
        )
      );
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
