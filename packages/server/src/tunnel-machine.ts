import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";

import type { OpenTunnelIdentity } from "@opentunnel/client";
import { Context, Data, Effect, Layer, Schema } from "effect";
import type { Scope as ScopeModule } from "effect";
import { SqlClient } from "effect/sql";

import { privateFile, requirePrivateDirectory } from "./private-state";
import { sqliteClientLayer } from "./sqlite-driver";
import {
  existingWindowsTunnelDirectory,
  windowsTunnelDirectory,
} from "./windows-acl";

const IdentityRow = Schema.Struct({
  id: Schema.String,
  hostname: Schema.String,
  token: Schema.String.check(Schema.isNonEmpty()),
  privateKey: Schema.String.check(Schema.isNonEmpty()),
  certificate: Schema.String.check(Schema.isNonEmpty()),
  chain: Schema.String.check(Schema.isNonEmpty()),
  certificateExpiry: Schema.DateFromString,
});

const PendingRow = Schema.Struct({
  id: Schema.String,
  hostname: Schema.String,
  token: Schema.String.check(Schema.isNonEmpty()),
  privateKey: Schema.String.check(Schema.isNonEmpty()),
  csr: Schema.String.check(Schema.isNonEmpty()),
});

const OwnerRow = Schema.Struct({
  token: Schema.String,
  pid: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 1, maximum: 2_147_483_647 })
  ),
});

const OwnerBindingRow = Schema.Struct({
  issuer: Schema.String.check(Schema.isNonEmpty()),
  subject: Schema.String.check(Schema.isNonEmpty()),
  api: Schema.String.check(Schema.isNonEmpty()),
  recordedAt: Schema.DateFromString,
});

const MarkerRow = Schema.Struct({
  state: Schema.Literals(["absent", "creating"]),
  createdAt: Schema.NullOr(Schema.DateFromString),
});

export const TUNNEL_PROFILE = "devver";

export interface OwnerBinding {
  readonly issuer: string;
  readonly subject: string;
  readonly api: string;
}

export interface MachineTunnelState {
  readonly identity: typeof IdentityRow.Type | undefined;
  readonly pending: typeof PendingRow.Type | undefined;
  readonly owner: typeof OwnerBindingRow.Type | undefined;
}

export class TunnelIdentityUnusable extends Data.TaggedError(
  "TunnelIdentityUnusable"
)<{
  message: string;
}> {}

export class TunnelOwnerMismatch extends Data.TaggedError(
  "TunnelOwnerMismatch"
)<{
  message: string;
}> {}

export class TunnelEnrollmentBusy extends Data.TaggedError(
  "TunnelEnrollmentBusy"
)<{
  message: string;
}> {}

export interface MachineTunnelService {
  readonly path: string;
  readonly withClaim: <A, E>(
    effect: Effect.Effect<A, E>
  ) => Effect.Effect<A, TunnelIdentityUnusable | TunnelEnrollmentBusy | E>;
  readonly read: Effect.Effect<MachineTunnelState, TunnelIdentityUnusable>;
  readonly bindOwner: (
    owner: OwnerBinding
  ) => Effect.Effect<void, TunnelIdentityUnusable | TunnelOwnerMismatch>;
  readonly saveIdentity: (
    identity: OpenTunnelIdentity
  ) => Effect.Effect<void, TunnelIdentityUnusable>;
  readonly savePending: (
    pending: typeof PendingRow.Type
  ) => Effect.Effect<void, TunnelIdentityUnusable>;
  readonly clearPending: Effect.Effect<void, TunnelIdentityUnusable>;
  readonly clearIdentity: Effect.Effect<void, TunnelIdentityUnusable>;
  readonly beginCreate: Effect.Effect<void, TunnelIdentityUnusable>;
  readonly markCreated: (
    identity: OpenTunnelIdentity
  ) => Effect.Effect<void, TunnelIdentityUnusable>;
  readonly markRefused: Effect.Effect<void, TunnelIdentityUnusable>;
  readonly settleMarker: Effect.Effect<
    void,
    TunnelIdentityUnusable | TunnelEnrollmentBusy
  >;
}

export const MachineTunnel = Context.Service<MachineTunnelService>(
  "devver/server/MachineTunnel"
);

const tunnelDirectory = async (): Promise<string> => {
  if (process.platform === "win32") {
    return await windowsTunnelDirectory();
  }
  if (process.getuid === undefined) {
    throw new Error("Tunnel state requires owner-only filesystem permissions");
  }
  const { xdgData } = await import("xdg-basedir");
  const data = xdgData ?? join(homedir(), ".local", "share");
  const root = join(data, "devver");
  await requirePrivateDirectory(root);
  const directory = join(root, "tunnel");
  await requirePrivateDirectory(directory);
  return directory;
};

const existingTunnelDirectory = async (): Promise<string | undefined> => {
  if (process.platform === "win32") {
    return await existingWindowsTunnelDirectory();
  }
  if (process.getuid === undefined) {
    return undefined;
  }
  const { xdgData } = await import("xdg-basedir");
  const data = xdgData ?? join(homedir(), ".local", "share");
  const directory = join(data, "devver", "tunnel");
  try {
    await requirePrivateDirectory(directory);
    return directory;
  } catch {
    return undefined;
  }
};

const unusable = () =>
  new TunnelIdentityUnusable({
    message:
      "The shared tunnel identity is unreadable; it was not replaced. Fix or remove the machine tunnel state manually.",
  });

const isNoSuchProcess = (error: unknown): error is Error & { code: "ESRCH" } =>
  error instanceof Error && "code" in error && error.code === "ESRCH";

const pidAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return !isNoSuchProcess(error);
  }
};

export const openMachineTunnel = (path: string) =>
  Effect.gen(function* () {
    yield* Effect.tryPromise({
      try: async () => {
        await privateFile(path);
      },
      catch: () => unusable(),
    });
    const context = yield* Layer.build(
      sqliteClientLayer({
        filename: path,
        disableWAL: true,
        busyTimeout: 5000,
      })
    );
    const sql = Context.get(context, SqlClient.SqlClient);
    yield* sql`CREATE TABLE IF NOT EXISTS tunnel_identity (
      key INTEGER PRIMARY KEY NOT NULL,
      id TEXT NOT NULL,
      hostname TEXT NOT NULL,
      token TEXT NOT NULL,
      private_key TEXT NOT NULL,
      certificate TEXT NOT NULL,
      chain TEXT NOT NULL,
      certificate_expiry TEXT NOT NULL
    ) STRICT`.pipe(Effect.mapError(() => unusable()));
    yield* sql`CREATE TABLE IF NOT EXISTS tunnel_pending (
      key INTEGER PRIMARY KEY NOT NULL,
      id TEXT NOT NULL,
      hostname TEXT NOT NULL,
      token TEXT NOT NULL,
      private_key TEXT NOT NULL,
      csr TEXT NOT NULL
    ) STRICT`.pipe(Effect.mapError(() => unusable()));
    yield* sql`CREATE TABLE IF NOT EXISTS tunnel_claim (
      key INTEGER PRIMARY KEY NOT NULL,
      token TEXT NOT NULL,
      pid INTEGER NOT NULL
    ) STRICT`.pipe(Effect.mapError(() => unusable()));

    yield* sql`CREATE TABLE IF NOT EXISTS tunnel_enrollment (
      key INTEGER PRIMARY KEY NOT NULL,
      marker TEXT NOT NULL,
      marker_at TEXT
    ) STRICT`.pipe(Effect.mapError(() => unusable()));

    yield* sql`CREATE TABLE IF NOT EXISTS tunnel_owner (
      key INTEGER PRIMARY KEY NOT NULL,
      issuer TEXT NOT NULL,
      subject TEXT NOT NULL,
      api TEXT NOT NULL,
      recorded_at TEXT NOT NULL
    ) STRICT`.pipe(Effect.mapError(() => unusable()));

    const claimOwner = Effect.fnUntraced(function* () {
      const token = randomUUID();
      const { blocked } = yield* sql
        .withTransaction(
          Effect.gen(function* () {
            const [row] =
              yield* sql`SELECT token, pid FROM tunnel_claim WHERE key = 0`;
            const owner =
              row === undefined
                ? undefined
                : yield* Schema.decodeUnknownEffect(OwnerRow)(row).pipe(
                    Effect.mapError(() => unusable())
                  );
            const held =
              owner !== undefined &&
              (owner.pid === process.pid
                ? owner.token !== token
                : pidAlive(owner.pid));
            if (held) {
              return { blocked: true };
            }
            yield* owner === undefined
              ? sql`INSERT INTO tunnel_claim (key, token, pid)
                VALUES (0, ${token}, ${process.pid})`
              : sql`UPDATE tunnel_claim SET token = ${token}, pid = ${process.pid} WHERE key = 0`;
            return { blocked: false };
          })
        )
        .pipe(Effect.mapError(() => unusable()));
      if (blocked) {
        return yield* new TunnelEnrollmentBusy({
          message:
            "Another devver server process is enrolling the shared tunnel; retry shortly.",
        });
      }
      return token;
    });

    const releaseOwner = (token: string) =>
      sql`DELETE FROM tunnel_claim WHERE key = 0 AND token = ${token}`.pipe(
        Effect.asVoid,
        Effect.mapError(() => unusable()),
        Effect.orDie
      );

    const withClaim = <A, E>(effect: Effect.Effect<A, E>) =>
      Effect.gen(function* () {
        const token = yield* claimOwner();
        return yield* Effect.ensuring(effect, releaseOwner(token));
      });

    const read = Effect.gen(function* () {
      const [identityRows, pendingRows, ownerRows] = yield* Effect.all([
        sql`SELECT id, hostname, token, private_key AS "privateKey", certificate, chain, certificate_expiry AS "certificateExpiry" FROM tunnel_identity WHERE key = 0`,
        sql`SELECT id, hostname, token, private_key AS "privateKey", csr FROM tunnel_pending WHERE key = 0`,
        sql`SELECT issuer, subject, api, recorded_at AS "recordedAt" FROM tunnel_owner WHERE key = 0`,
      ]);
      const [identityRow] = identityRows;
      const [pendingRow] = pendingRows;
      const [ownerRow] = ownerRows;
      return {
        identity:
          identityRow === undefined
            ? undefined
            : yield* Schema.decodeUnknownEffect(IdentityRow)(identityRow).pipe(
                Effect.mapError(() => unusable())
              ),
        pending:
          pendingRow === undefined
            ? undefined
            : yield* Schema.decodeUnknownEffect(PendingRow)(pendingRow).pipe(
                Effect.mapError(() => unusable())
              ),
        owner:
          ownerRow === undefined
            ? undefined
            : yield* Schema.decodeUnknownEffect(OwnerBindingRow)(ownerRow).pipe(
                Effect.mapError(() => unusable())
              ),
      };
    }).pipe(Effect.mapError(() => unusable()));

    const bindOwner = (owner: OwnerBinding) =>
      sql
        .withTransaction(
          Effect.gen(function* () {
            const [row] =
              yield* sql`SELECT issuer, subject FROM tunnel_owner WHERE key = 0`;
            const recorded =
              row === undefined
                ? undefined
                : yield* Schema.decodeUnknownEffect(
                    Schema.Struct({
                      issuer: Schema.String,
                      subject: Schema.String,
                    })
                  )(row).pipe(Effect.mapError(() => unusable()));
            if (
              recorded !== undefined &&
              (recorded.issuer !== owner.issuer ||
                recorded.subject !== owner.subject)
            ) {
              return yield* new TunnelOwnerMismatch({
                message:
                  "This machine's shared tunnel belongs to another account. Remove the machine tunnel state to enroll a new tunnel, or publish with the original account.",
              });
            }
            return yield* sql`INSERT INTO tunnel_owner (key, issuer, subject, api, recorded_at)
              VALUES (0, ${owner.issuer}, ${owner.subject}, ${owner.api}, ${new Date().toISOString()})
              ON CONFLICT(key) DO UPDATE SET api = excluded.api, recorded_at = excluded.recorded_at
              WHERE tunnel_owner.issuer = excluded.issuer AND tunnel_owner.subject = excluded.subject`.pipe(
              Effect.asVoid
            );
          })
        )
        .pipe(Effect.mapError(() => unusable()));

    const saveIdentity = (identity: OpenTunnelIdentity) =>
      Effect.gen(function* () {
        yield* sql`INSERT INTO tunnel_identity (key, id, hostname, token, private_key, certificate, chain, certificate_expiry)
          VALUES (0, ${identity.id}, ${identity.hostname}, ${identity.token}, ${identity.privateKey}, ${identity.certificate}, ${identity.chain}, ${identity.certificateExpiry.toISOString()})
          ON CONFLICT(key) DO UPDATE SET id = excluded.id, hostname = excluded.hostname,
            token = excluded.token, private_key = excluded.private_key,
            certificate = excluded.certificate, chain = excluded.chain,
            certificate_expiry = excluded.certificate_expiry`;
        yield* sql`DELETE FROM tunnel_pending WHERE key = 0`;
      }).pipe(Effect.mapError(() => unusable()));

    const savePending = (pending: typeof PendingRow.Type) =>
      sql`INSERT INTO tunnel_pending (key, id, hostname, token, private_key, csr)
          VALUES (0, ${pending.id}, ${pending.hostname}, ${pending.token}, ${pending.privateKey}, ${pending.csr})
          ON CONFLICT(key) DO UPDATE SET id = excluded.id, hostname = excluded.hostname,
            token = excluded.token, private_key = excluded.private_key, csr = excluded.csr`.pipe(
        Effect.asVoid,
        Effect.mapError(() => unusable())
      );

    const clearPending = sql`DELETE FROM tunnel_pending WHERE key = 0`.pipe(
      Effect.asVoid,
      Effect.mapError(() => unusable())
    );

    const clearIdentity = Effect.gen(function* () {
      yield* sql`DELETE FROM tunnel_identity WHERE key = 0`;
      yield* sql`DELETE FROM tunnel_owner WHERE key = 0`;
    }).pipe(
      Effect.asVoid,
      Effect.mapError(() => unusable())
    );

    const beginCreate =
      sql`INSERT INTO tunnel_enrollment (key, marker, marker_at)
        VALUES (0, 'creating', ${new Date().toISOString()})
        ON CONFLICT(key) DO UPDATE SET marker = 'creating', marker_at = excluded.marker_at`.pipe(
        Effect.asVoid,
        Effect.mapError(() => unusable())
      );

    const settleMarker = Effect.gen(function* () {
      const [row] =
        yield* sql`SELECT marker AS "state", marker_at AS "createdAt" FROM tunnel_enrollment WHERE key = 0`.pipe(
          Effect.mapError(() => unusable())
        );
      const marker =
        row === undefined
          ? undefined
          : yield* Schema.decodeUnknownEffect(MarkerRow)(row).pipe(
              Effect.mapError(() => unusable())
            );
      if (marker === undefined || marker.state !== "creating") {
        return yield* Effect.void;
      }
      const age = Date.now() - (marker.createdAt?.getTime() ?? 0);
      if (age < 10 * 60_000) {
        return yield* new TunnelEnrollmentBusy({
          message:
            "A recent shared tunnel creation may still be in progress; the certificate quota must not be spent twice. Retry later or remove the machine tunnel state deliberately.",
        });
      }
      yield* sql`UPDATE tunnel_enrollment SET marker = 'absent', marker_at = NULL WHERE key = 0`.pipe(
        Effect.mapError(() => unusable())
      );
      return yield* Effect.void;
    });

    const markCreated = (identity: OpenTunnelIdentity) =>
      Effect.gen(function* () {
        yield* saveIdentity(identity);
        yield* sql`INSERT INTO tunnel_enrollment (key, marker, marker_at)
          VALUES (0, 'absent', NULL)
          ON CONFLICT(key) DO UPDATE SET marker = 'absent', marker_at = NULL`;
      }).pipe(Effect.mapError(() => unusable()));

    const markRefused =
      sql`INSERT INTO tunnel_enrollment (key, marker, marker_at)
        VALUES (0, 'absent', NULL)
        ON CONFLICT(key) DO UPDATE SET marker = 'absent', marker_at = NULL`.pipe(
        Effect.asVoid,
        Effect.mapError(() => unusable())
      );

    return {
      path,
      withClaim,
      read,
      bindOwner,
      saveIdentity,
      savePending,
      clearPending,
      clearIdentity,
      beginCreate,
      markCreated,
      markRefused,
      settleMarker,
    } satisfies MachineTunnelService;
  }).pipe(
    Effect.mapError((error): TunnelIdentityUnusable =>
      error instanceof TunnelIdentityUnusable ? error : unusable()
    )
  );

const MACHINES = new Map<string, MachineTunnelService>();

const openedMachine = (
  path: string
): Effect.Effect<
  MachineTunnelService,
  TunnelIdentityUnusable,
  ScopeModule.Scope
> => {
  const existing = MACHINES.get(path);
  if (existing !== undefined) {
    return Effect.succeed(existing);
  }
  return Effect.map(openMachineTunnel(path), (machine) => {
    MACHINES.set(path, machine);
    return machine;
  });
};

const degradedMachine = (path: string): MachineTunnelService => ({
  path,
  withClaim: () => Effect.fail(unusable()),
  read: Effect.fail(unusable()),
  bindOwner: () => Effect.fail(unusable()),
  saveIdentity: () => Effect.fail(unusable()),
  savePending: () => Effect.fail(unusable()),
  clearPending: Effect.fail(unusable()),
  clearIdentity: Effect.fail(unusable()),
  beginCreate: Effect.fail(unusable()),
  markCreated: () => Effect.fail(unusable()),
  markRefused: Effect.fail(unusable()),
  settleMarker: Effect.fail(unusable()),
});

export const machineTunnelLayer = Layer.effect(
  MachineTunnel,
  Effect.gen(function* () {
    const directory =
      (yield* Effect.promise(async () => await existingTunnelDirectory())) ??
      (yield* Effect.tryPromise({
        try: async () => await tunnelDirectory(),
        catch: () => unusable(),
      }));
    const path = join(directory, "tunnel.sqlite");
    return yield* openedMachine(path).pipe(
      Effect.catch(() =>
        Effect.gen(function* () {
          yield* Effect.log(
            "Publishing is unavailable: the shared tunnel state is unreadable and was not replaced."
          );
          return degradedMachine(path);
        })
      )
    );
  })
);
