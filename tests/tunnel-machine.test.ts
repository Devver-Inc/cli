import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  Cause,
  Duration,
  Effect,
  Exit,
  Fiber,
  Option,
  Scope as ScopeModule,
} from "effect";

import {
  TunnelEnrollmentBusy,
  TunnelIdentityUnusable,
  openMachineTunnel,
} from "../packages/server/tunnel";
import type { MachineTunnelService } from "../packages/server/tunnel";

const identity = {
  id: "0f4d1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b",
  hostname: "0f4d1a2b.share.dev.devver.app",
  token: "rly_test_token",
  privateKey: "-----BEGIN PRIVATE KEY-----\ntest\n-----END PRIVATE KEY-----",
  certificate: "-----BEGIN CERTIFICATE-----\ntest\n-----END CERTIFICATE-----",
  chain: "-----BEGIN CERTIFICATE-----\nchain\n-----END CERTIFICATE-----",
  certificateExpiry: new Date("2027-01-01T00:00:00.000Z"),
};

const pending = {
  id: identity.id,
  hostname: identity.hostname,
  token: "rly_pending_token",
  privateKey: identity.privateKey,
  csr: "-----BEGIN CERTIFICATE REQUEST-----\ntest\n-----END CERTIFICATE REQUEST-----",
};

interface Fixture {
  readonly machine: MachineTunnelService;
  readonly scope: ScopeModule.Scope;
  readonly close: () => Promise<void>;
}

const openFixture = async (name: string): Promise<Fixture> => {
  const directory = await mkdtemp(join(tmpdir(), name));
  const path = join(directory, "tunnel.sqlite");
  const scope = await Effect.runPromise(ScopeModule.make());
  const machine = await Effect.runPromise(
    openMachineTunnel(path).pipe(
      Effect.provideService(ScopeModule.Scope, scope)
    )
  );
  return {
    machine,
    scope,
    close: async () => {
      await Effect.runPromise(
        ScopeModule.close(scope, Exit.void).pipe(Effect.ignore)
      );
      await rm(directory, { recursive: true, force: true });
    },
  };
};

const isBusy = (exit: Exit.Exit<unknown, unknown>): boolean =>
  Exit.isFailure(exit) &&
  Option.getOrUndefined(Cause.findErrorOption(exit.cause)) instanceof
    TunnelEnrollmentBusy;

const isUnusable = (exit: Exit.Exit<unknown, unknown>): boolean =>
  Exit.isFailure(exit) &&
  Option.getOrUndefined(Cause.findErrorOption(exit.cause)) instanceof
    TunnelIdentityUnusable;

test("machine tunnel persists identity and pending rows across reopen", async () => {
  const fixture = await openFixture("devver-tunnel-machine-");
  try {
    const empty = await Effect.runPromise(fixture.machine.read);
    expect(empty.identity).toBeUndefined();
    expect(empty.pending).toBeUndefined();

    await Effect.runPromise(fixture.machine.savePending(pending));
    const resumed = await Effect.runPromise(fixture.machine.read);
    expect(resumed.pending).toEqual(pending);

    await Effect.runPromise(fixture.machine.saveIdentity(identity));
    const enrolled = await Effect.runPromise(fixture.machine.read);
    expect(enrolled.identity).toEqual(identity);
    expect(enrolled.pending).toBeUndefined();

    await Effect.runPromise(fixture.machine.clearIdentity);
    expect(
      (await Effect.runPromise(fixture.machine.read)).identity
    ).toBeUndefined();
  } finally {
    await fixture.close();
  }
});

test("withClaim serializes enrollment and releases the claim afterwards", async () => {
  const fixture = await openFixture("devver-tunnel-claim-");
  try {
    const program = Effect.gen(function* () {
      const held = yield* Effect.forkScoped(
        fixture.machine.withClaim(Effect.sleep(Duration.millis(150)))
      );
      yield* Effect.sleep(Duration.millis(40));
      const concurrent = yield* Effect.exit(
        fixture.machine.withClaim(Effect.void)
      );
      yield* Fiber.await(held);
      const afterRelease = yield* Effect.exit(
        fixture.machine.withClaim(Effect.void)
      );
      const failing = yield* Effect.exit(
        fixture.machine.withClaim(
          Effect.fail(new TunnelIdentityUnusable({ message: "inner failure" }))
        )
      );
      const afterFailure = yield* Effect.exit(
        fixture.machine.withClaim(Effect.void)
      );
      return { concurrent, afterRelease, failing, afterFailure };
    });
    const outcome = await Effect.runPromiseExit(
      Effect.provideService(program, ScopeModule.Scope, fixture.scope)
    );
    const value = Exit.isSuccess(outcome)
      ? outcome.value
      : {
          concurrent: Exit.void,
          afterRelease: Exit.void,
          failing: Exit.void,
          afterFailure: Exit.void,
        };
    expect(isBusy(value.concurrent)).toBe(true);
    expect(Exit.isSuccess(value.afterRelease)).toBe(true);
    expect(isUnusable(value.failing)).toBe(true);
    expect(Exit.isSuccess(value.afterFailure)).toBe(true);
  } finally {
    await fixture.close();
  }
});

test("the enrollment marker blocks retry until it ages out", async () => {
  const fixture = await openFixture("devver-tunnel-marker-");
  const database = new Database(fixture.machine.path);
  try {
    expect(
      Exit.isSuccess(await Effect.runPromiseExit(fixture.machine.settleMarker))
    ).toBe(true);

    await Effect.runPromise(
      fixture.machine.withClaim(fixture.machine.beginCreate)
    );
    expect(
      isBusy(await Effect.runPromiseExit(fixture.machine.settleMarker))
    ).toBe(true);

    database
      .prepare("UPDATE tunnel_enrollment SET marker_at = ? WHERE key = 0")
      .run(new Date(Date.now() - 11 * 60_000).toISOString());
    expect(
      Exit.isSuccess(await Effect.runPromiseExit(fixture.machine.settleMarker))
    ).toBe(true);

    await Effect.runPromise(fixture.machine.beginCreate);
    await Effect.runPromise(fixture.machine.markCreated(identity));
    const enrolled = await Effect.runPromise(fixture.machine.read);
    expect(enrolled.identity).toEqual(identity);
    expect(
      Exit.isSuccess(await Effect.runPromiseExit(fixture.machine.settleMarker))
    ).toBe(true);

    await Effect.runPromise(fixture.machine.clearIdentity);
    await Effect.runPromise(fixture.machine.beginCreate);
    await Effect.runPromise(fixture.machine.markRefused);
    expect(
      Exit.isSuccess(await Effect.runPromiseExit(fixture.machine.settleMarker))
    ).toBe(true);
    expect(
      (await Effect.runPromise(fixture.machine.read)).identity
    ).toBeUndefined();
  } finally {
    database.close();
    await fixture.close();
  }
});

test("corrupt identity and enrollment state fail closed", async () => {
  const fixture = await openFixture("devver-tunnel-corrupt-");
  const database = new Database(fixture.machine.path);
  try {
    database
      .prepare(
        "INSERT INTO tunnel_identity (key, id, hostname, token, private_key, certificate, chain, certificate_expiry) VALUES (0, ?, ?, ?, ?, ?, ?, ?)"
      )
      .run(
        identity.id,
        identity.hostname,
        identity.token,
        identity.privateKey,
        identity.certificate,
        identity.chain,
        "not-a-date"
      );
    expect(isUnusable(await Effect.runPromiseExit(fixture.machine.read))).toBe(
      true
    );
    expect(
      isUnusable(
        await Effect.runPromiseExit(
          fixture.machine.withClaim(fixture.machine.read)
        )
      )
    ).toBe(true);

    database.prepare("DELETE FROM tunnel_identity WHERE key = 0").run();
    database
      .prepare("INSERT INTO tunnel_claim (key, token, pid) VALUES (0, ?, ?)")
      .run("owner-token", -1);
    expect(
      isUnusable(
        await Effect.runPromiseExit(
          fixture.machine.withClaim(fixture.machine.read)
        )
      )
    ).toBe(true);

    database
      .prepare("UPDATE tunnel_claim SET pid = ? WHERE key = 0")
      .run(2_000_000_000);
    expect(
      Exit.isSuccess(
        await Effect.runPromiseExit(fixture.machine.withClaim(Effect.void))
      )
    ).toBe(true);

    database
      .prepare(
        "INSERT INTO tunnel_enrollment (key, marker, marker_at) VALUES (0, 'garbage', NULL)"
      )
      .run();
    expect(
      isUnusable(await Effect.runPromiseExit(fixture.machine.settleMarker))
    ).toBe(true);
  } finally {
    database.close();
    await fixture.close();
  }
});

test("owner binding survives reopen and refuses a different account", async () => {
  const fixture = await openFixture("devver-machine-owner-");
  try {
    const first = {
      issuer: "https://auth.example",
      subject: "account-a",
      api: "https://share.dev.devver.app",
    };
    await Effect.runPromise(fixture.machine.bindOwner(first));
    const bound = (await Effect.runPromise(fixture.machine.read)).owner;
    expect(bound?.issuer).toBe(first.issuer);
    expect(bound?.subject).toBe(first.subject);
    expect(bound?.api).toBe(first.api);

    const reopened = await Effect.runPromise(
      openMachineTunnel(join(fixture.machine.path, "..", "tunnel.sqlite")).pipe(
        Effect.provideService(ScopeModule.Scope, fixture.scope)
      )
    );
    const persisted = (await Effect.runPromise(reopened.read)).owner;
    expect(persisted?.issuer).toBe(first.issuer);
    expect(persisted?.subject).toBe(first.subject);
    expect(persisted?.api).toBe(first.api);

    const mismatch = await Effect.runPromiseExit(
      reopened.bindOwner({
        issuer: "https://auth.example",
        subject: "account-b",
        api: first.api,
      })
    );
    expect(mismatch._tag).toBe("Failure");
    expect((await Effect.runPromise(reopened.read)).owner?.subject).toBe(
      first.subject
    );

    await Effect.runPromise(
      reopened.bindOwner({ ...first, api: "https://share.example" })
    );
    expect((await Effect.runPromise(reopened.read)).owner?.api).toBe(
      "https://share.example"
    );

    await Effect.runPromise(reopened.clearIdentity);
    expect((await Effect.runPromise(reopened.read)).owner).toBeUndefined();
  } finally {
    await fixture.close();
  }
});
