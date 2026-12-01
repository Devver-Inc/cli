import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { OpenTunnelClientError } from "@opentunnel/client/effect";
import type {
  OpenTunnelRoute,
  OpenTunnelRoutes,
} from "@opentunnel/client/effect";
import { Effect, Exit, Scope as ScopeModule } from "effect";

import { openDeploymentStore } from "../packages/server/deployments";
import type { StoreService } from "../packages/server/deployments";
import { openPublications, PublishFailure } from "../packages/server/tunnel";
import type {
  MachineTunnelService,
  PublicationStore,
  TunnelBridge,
  TunnelConnection,
} from "../packages/server/tunnel";

const isTcpAddress = (
  address: AddressInfo | string | null
): address is AddressInfo => address !== null && typeof address !== "string";

const first = "11111111-1111-4111-8111-111111111111";
const second = "22222222-2222-4222-8222-222222222222";

const routeName = (deploymentId: string) =>
  `d${deploymentId.replaceAll("-", "")}`;

const publicHostFor = (deploymentId: string) =>
  `${routeName(deploymentId)}.identity.example.com`;

const isPlainTarget = (value: string | OpenTunnelRoute): value is string =>
  typeof value === "string";

const firstTarget = (routes: OpenTunnelRoutes) => {
  const [value] = Object.values(routes);
  if (value === undefined) {
    return "";
  }
  return isPlainTarget(value) ? value : value.target;
};

const get = async (target: string, host: string) =>
  await new Promise<number>((resolve, reject) => {
    const incoming = request(`http://${target}/`, {
      headers: { Host: host },
      agent: false,
    });
    incoming.on("response", (response) => {
      response.resume();
      response.on("end", () => {
        resolve(response.statusCode ?? 0);
      });
    });
    incoming.on("error", reject);
    incoming.end();
  });

interface Fixture {
  readonly store: StoreService;
  readonly close: () => Promise<void>;
  readonly restart: () => Promise<PublicationsHarness>;
}

interface PublicationsHarness {
  readonly publish: (
    deploymentId: string,
    shareToken?: string
  ) => Promise<string>;
  readonly unpublish: (deploymentId: string) => Promise<void>;
  readonly publicUrl: (deploymentId: string) => string | undefined;
  readonly state: {
    connects: number;
    closes: number;
    failConnect: boolean;
    failRoutes: boolean;
    routes: string[];
    target: string;
  };
  readonly saved: () => Promise<readonly string[]>;
  readonly appPort: number;
}

const readyMachine = (path: string): MachineTunnelService => ({
  path,
  withClaim: (effect) => effect,
  read: Effect.succeed({
    identity: {
      id: "machine-tunnel-id",
      hostname: "identity.example.com",
      token: "tunnel-token",
      privateKey: "private-key",
      certificate: "certificate",
      chain: "chain",
      certificateExpiry: new Date(Date.now() + 86_400_000),
    },
    pending: undefined,
  }),
  saveIdentity: () => Effect.void,
  savePending: () => Effect.void,
  clearPending: Effect.void,
  clearIdentity: Effect.void,
  beginCreate: Effect.void,
  markCreated: () => Effect.void,
  markRefused: Effect.void,
  settleMarker: Effect.void,
});

async function openHarness(options: {
  readonly store: StoreService;
  readonly appPort: number;
  readonly machine: MachineTunnelService;
  readonly state: PublicationsHarness["state"];
  readonly scope: ScopeModule.Scope;
}): Promise<PublicationsHarness> {
  const store: PublicationStore = {
    read: (deploymentId) =>
      Effect.map(options.store.read(deploymentId), (deployment) =>
        deployment === undefined ? undefined : { status: deployment.status }
      ),
    saved: options.store.publications,
    publish: options.store.publish,
    unpublish: options.store.unpublish,
  };
  const host = {
    url: (deploymentId: string) =>
      `http://deployment.instance.localhost:${options.appPort}/#${deploymentId}`,
  };
  const bridge: TunnelBridge = {
    connect: (routes) =>
      Effect.gen(function* () {
        if (options.state.failConnect) {
          return yield* new OpenTunnelClientError({
            message: "Fixture relay failure",
            cause: undefined,
          });
        }
        options.state.connects += 1;

        options.state.target = firstTarget(routes);
        options.state.routes = Object.keys(routes);
        const connection: TunnelConnection = {
          hostname: "identity.example.com",
          setRoutes: (next) =>
            options.state.failRoutes
              ? Effect.fail(
                  new PublishFailure({
                    reason: "route-rejected",
                    message: "Fixture route update failure",
                  })
                )
              : Effect.sync(() => {
                  options.state.target = firstTarget(next);
                  options.state.routes = Object.keys(next);
                }),
          closed: Effect.never,
          close: Effect.sync(() => {
            options.state.closes += 1;
          }),
        };
        return connection;
      }),
    createWithShareToken: () => Effect.void,
  };
  const service = await Effect.runPromise(
    openPublications({
      store,
      host,
      machine: options.machine,
      bridge,
    }).pipe(Effect.provideService(ScopeModule.Scope, options.scope))
  );
  return {
    publish: async (deploymentId, shareToken) => {
      await Effect.runPromise(
        service.publish(deploymentId, shareToken).pipe(Effect.asVoid)
      );
      return service.publicUrl(deploymentId) ?? "";
    },
    unpublish: async (deploymentId) => {
      await Effect.runPromise(service.unpublish(deploymentId));
      return undefined;
    },
    publicUrl: service.publicUrl,
    state: options.state,
    saved: async () =>
      await Effect.runPromise(
        Effect.map(options.store.publications, (rows) =>
          rows.map((row) => row.deploymentId)
        )
      ),
    appPort: options.appPort,
  };
}

async function fixture(): Promise<Fixture & PublicationsHarness> {
  const directory = await mkdtemp(join(tmpdir(), "devver-publications-"));
  const scope = await Effect.runPromise(ScopeModule.make());
  const store = await Effect.runPromise(
    openDeploymentStore(join(directory, "deployments.sqlite")).pipe(
      Effect.provideService(ScopeModule.Scope, scope)
    )
  );
  const app = createServer((_incoming, response) => {
    response.end("preview");
  });
  await new Promise<void>((resolve) => {
    app.listen(0, "127.0.0.1", resolve);
  });
  const address = app.address();
  if (!isTcpAddress(address)) {
    throw new Error("Fixture app did not bind");
  }
  for (const deploymentId of [first, second]) {
    await Effect.runPromise(
      store.record({
        deploymentId,
        repositoryId: "a".repeat(64),
        commit: "b".repeat(40),
        parentDeploymentId: null,
        secondParentDeploymentId: null,
        worktree: directory,
        source: null,
        lifecycle: "workflow",
      })
    );
    await Effect.runPromise(store.markReady(deploymentId));
  }
  const state: PublicationsHarness["state"] = {
    connects: 0,
    closes: 0,
    failConnect: false,
    failRoutes: false,
    routes: [],
    target: "",
  };
  const machine = readyMachine(join(directory, "tunnel.sqlite"));
  let harness = await openHarness({
    store,
    appPort: address.port,
    machine,
    state,
    scope,
  });
  return {
    ...harness,
    store,
    close: async () => {
      await Effect.runPromise(
        ScopeModule.close(scope, Exit.void).pipe(Effect.ignore)
      );
      await new Promise<void>((resolve) => {
        app.close(() => {
          resolve();
        });
        app.closeAllConnections();
      });
      await rm(directory, { recursive: true, force: true });
    },
    restart: async () => {
      harness = await openHarness({
        store,
        appPort: address.port,
        machine,
        state,
        scope,
      });
      const allReady = async () => {
        const saved = await harness.saved();
        return saved.every(
          (deploymentId) => harness.publicUrl(deploymentId) !== undefined
        );
      };
      for (let attempt = 0; attempt < 100; attempt += 1) {
        if (await allReady()) {
          return harness;
        }
        await Bun.sleep(5);
      }
      throw new Error("Fixture publications were not restored");
    },
  };
}

const rejectedPublish = async (promise: Promise<string>) => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return undefined;
};

test("a failed publication never admits traffic and rolls back durable intent", async () => {
  const opened = await fixture();
  try {
    opened.state.failConnect = true;
    const outcome = await rejectedPublish(opened.publish(first));
    expect(outcome).toBeInstanceOf(PublishFailure);
    expect(opened.publicUrl(first)).toBeUndefined();
    expect(await opened.saved()).toEqual([]);
  } finally {
    await opened.close();
  }
});

test("a failed route admission on an established connection revokes the new route", async () => {
  const opened = await fixture();
  try {
    const firstUrl = await opened.publish(first);
    opened.state.failRoutes = true;
    const outcome = await rejectedPublish(opened.publish(second));
    expect(outcome).toBeInstanceOf(PublishFailure);
    expect(opened.publicUrl(second)).toBeUndefined();
    expect(await opened.saved()).toEqual([first]);
    expect(await get(opened.state.target, publicHostFor(first))).toBe(200);
    opened.state.failRoutes = false;
    const secondUrl = await opened.publish(second);
    expect(secondUrl).toContain(`d${second.replaceAll("-", "")}.`);
    expect(await get(opened.state.target, publicHostFor(first))).toBe(200);
    expect(await get(opened.state.target, publicHostFor(second))).toBe(200);
    expect(firstUrl).not.toBe(secondUrl);
  } finally {
    await opened.close();
  }
});

test("one connection serves multiple publications and unpublish revokes only its route", async () => {
  const opened = await fixture();
  try {
    const firstUrl = await opened.publish(first);
    const secondUrl = await opened.publish(second);
    expect(firstUrl).not.toBe(secondUrl);
    expect(opened.state.connects).toBe(1);
    expect(opened.state.routes).toEqual([routeName(first), routeName(second)]);
    expect(await get(opened.state.target, publicHostFor(first))).toBe(200);
    expect(await get(opened.state.target, publicHostFor(second))).toBe(200);
    await opened.unpublish(first);
    expect(await get(opened.state.target, publicHostFor(first))).toBe(404);
    expect(await get(opened.state.target, publicHostFor(second))).toBe(200);
    expect(await opened.saved()).toEqual([second]);
  } finally {
    await opened.close();
  }
});

test("restart restores only saved publications and reconnects once", async () => {
  const opened = await fixture();
  try {
    const url = await opened.publish(first);
    await opened.publish(second);
    await opened.unpublish(second);
    const baselineConnects = opened.state.connects;
    const restored = await opened.restart();
    expect(restored.publicUrl(first)).toBe(url);
    expect(restored.publicUrl(second)).toBeUndefined();
    expect(restored.state.connects).toBe(baselineConnects + 1);
    expect(await get(restored.state.target, publicHostFor(first))).toBe(200);
    expect(await get(restored.state.target, publicHostFor(second))).toBe(404);
  } finally {
    await opened.close();
  }
});

test("a refused connect records no publication and revokes partial state", async () => {
  const opened = await fixture();
  try {
    opened.state.failConnect = true;
    const outcome = await rejectedPublish(opened.publish(second));
    expect(outcome).toBeInstanceOf(PublishFailure);
    expect(opened.publicUrl(second)).toBeUndefined();
    expect(await opened.saved()).toEqual([]);
  } finally {
    await opened.close();
  }
});
