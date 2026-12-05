import { randomUUID } from "node:crypto";

import { Context, Data, Effect, Exit, Layer, Schema } from "effect";
import type { SchemaError } from "effect/Schema";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";

import {
  CompositionFailure,
  CompositionIntentSchema,
  CompositionNameSchema,
  CompositionSchema,
} from "./deployment/composition";
import type { Composition, CompositionIntent } from "./deployment/composition";
import type {
  DeployStage,
  Deployment,
  NewDeployment,
} from "./deployment/record";
import { DeploymentSchema, NewDeploymentSchema } from "./deployment/record";
import { DeploymentSpecificationSchema } from "./deployment/specification";
import type { DeploymentSpecification } from "./deployment/specification";
import { privateFile } from "./private-state";
import { sqliteClientLayer } from "./sqlite-driver";

const SpecificationRow = Schema.Struct({
  version: Schema.Literals([1]),
  specification: Schema.fromJsonString(DeploymentSpecificationSchema),
});

const PortSchema = Schema.NumberFromString.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 1, maximum: 65_535 })
);

const APP_PORT = "appPort";

const AppRow = Schema.Struct({
  appId: Schema.String.check(Schema.isUUID(4)),
  appName: CompositionNameSchema,
  repositoryId: Schema.NullOr(Schema.String),
});
const ServiceRow = Schema.Struct({
  serviceId: Schema.String.check(Schema.isUUID(4)),
  appId: Schema.String.check(Schema.isUUID(4)),
  serviceName: CompositionNameSchema,
  repositoryId: Schema.String,
  selector: Schema.String,
});
const CompositionRow = Schema.Struct({
  snapshot: Schema.fromJsonString(CompositionSchema),
});
const ResolveInput = Schema.Struct({
  deploymentId: Schema.String.check(Schema.isUUID(4)),
  repositoryId: Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/u)),
  repositoryName: Schema.String,
  intent: CompositionIntentSchema,
});
const StoredDeployment = Schema.Struct({
  ...DeploymentSchema.fields,
  serviceSelector: Schema.NullOr(Schema.String.check(Schema.isNonEmpty())),
});
const normalizeDeployment = ({
  serviceSelector,
  ...deployment
}: typeof StoredDeployment.Type): Deployment =>
  serviceSelector === null ? deployment : { ...deployment, serviceSelector };

class DeploymentStoreError extends Data.TaggedError("DeploymentStoreError")<{
  message: string;
}> {}

export const DeploymentStore = Context.Service<StoreService>(
  "devver/server/DeploymentStore"
);

export interface StoreService extends Record<string, unknown> {
  readonly resolveComposition: (
    input: typeof ResolveInput.Type,
    url: (deploymentId: string) => string
  ) => Effect.Effect<Composition, CompositionFailure | SchemaError | SqlError>;
  readonly readComposition: (
    deploymentId: string
  ) => Effect.Effect<Composition | undefined, SchemaError | SqlError>;
  readonly releaseConnections: (
    deploymentId: string
  ) => Effect.Effect<void, SqlError>;
  readonly assertRemovable: (
    deploymentId: string
  ) => Effect.Effect<void, CompositionFailure | SqlError>;
  readonly beginRemoval: (
    deploymentId: string
  ) => Effect.Effect<void, CompositionFailure | SqlError>;
  readonly finishRemoval: (
    deploymentId: string
  ) => Effect.Effect<void, CompositionFailure | SqlError>;
  readonly pendingRemovals: Effect.Effect<
    readonly Deployment[],
    SchemaError | SqlError
  >;
  readonly removeService: (
    serviceId: string
  ) => Effect.Effect<void, CompositionFailure | SqlError>;
  readonly publications: Effect.Effect<
    readonly { readonly deploymentId: string }[],
    SchemaError | SqlError
  >;
  readonly publish: (deploymentId: string) => Effect.Effect<void, SqlError>;
  readonly unpublish: (deploymentId: string) => Effect.Effect<void, SqlError>;
  readonly listApps: Effect.Effect<
    readonly (typeof AppRow.Type)[],
    SchemaError | SqlError
  >;
  readonly listServices: Effect.Effect<
    readonly (typeof ServiceRow.Type)[],
    SchemaError | SqlError
  >;
  readonly record: (
    input: NewDeployment
  ) => Effect.Effect<void, SchemaError | SqlError>;
  readonly rename: (
    deploymentId: string,
    displayName: string
  ) => Effect.Effect<boolean, SqlError>;
  readonly markReady: (
    deploymentId: string
  ) => Effect.Effect<unknown, SqlError>;
  readonly markFailed: (
    deploymentId: string,
    stage: DeployStage
  ) => Effect.Effect<unknown, SqlError>;
  readonly markDegraded: (
    deploymentId: string,
    stage: DeployStage
  ) => Effect.Effect<unknown, SqlError>;
  readonly read: (
    deploymentId: string
  ) => Effect.Effect<Deployment | undefined, SchemaError | SqlError>;
  readonly readSpecification: (
    deploymentId: string
  ) => Effect.Effect<
    DeploymentSpecification | undefined,
    SchemaError | SqlError
  >;
  readonly recordSpecification: (
    deploymentId: string,
    specification: DeploymentSpecification
  ) => Effect.Effect<DeploymentSpecification, SchemaError | SqlError>;
  readonly list: Effect.Effect<
    {
      readonly deployments: readonly Deployment[];
      readonly unreadable: number;
    },
    SchemaError | SqlError
  >;
  readonly appPort: Effect.Effect<number | undefined, SchemaError | SqlError>;
  readonly setAppPort: (
    port: number
  ) => Effect.Effect<void, SchemaError | SqlError>;
}

export const openDeploymentStore = (path: string) =>
  Effect.gen(function* () {
    yield* Effect.tryPromise({
      try: async () => {
        await privateFile(path);
      },
      catch: () =>
        new DeploymentStoreError({
          message: "Deployment records must be owner-only",
        }),
    });
    const sql = yield* Effect.gen(function* () {
      const context = yield* Effect.exit(
        Layer.build(
          sqliteClientLayer({
            filename: path,
            disableWAL: true,
            busyTimeout: 0,
          })
        )
      );
      if (Exit.isFailure(context)) {
        return yield* new DeploymentStoreError({
          message: "Deployment records could not be opened",
        });
      }
      return Context.get(context.value, SqlClient.SqlClient);
    });
    yield* sql`CREATE TABLE IF NOT EXISTS deployments (
      deploymentId TEXT PRIMARY KEY NOT NULL,
      repositoryId TEXT NOT NULL,
      commitSha TEXT NOT NULL,
      parentDeploymentId TEXT REFERENCES deployments(deploymentId),
      worktree TEXT NOT NULL,
      status TEXT NOT NULL,
      stage TEXT,
      createdAt TEXT NOT NULL
    ) STRICT`;
    const columns = yield* Schema.decodeUnknownEffect(
      Schema.Array(Schema.Struct({ name: Schema.String }))
    )(yield* sql`PRAGMA table_info(deployments)`);
    if (!columns.some((column) => column.name === "displayName")) {
      yield* sql`ALTER TABLE deployments ADD COLUMN displayName TEXT`;
    }
    if (!columns.some((column) => column.name === "source")) {
      yield* sql`ALTER TABLE deployments ADD COLUMN source TEXT`;
    }
    if (!columns.some((column) => column.name === "serviceSelector")) {
      yield* sql`ALTER TABLE deployments ADD COLUMN serviceSelector TEXT`;
    }
    if (!columns.some((column) => column.name === "lifecycle")) {
      yield* sql`ALTER TABLE deployments ADD COLUMN lifecycle TEXT NOT NULL DEFAULT 'inline'`;
    }
    if (columns.some((column) => column.name === "sitePort")) {
      yield* sql`ALTER TABLE deployments DROP COLUMN sitePort`;
    }
    if (!columns.some((column) => column.name === "secondParentDeploymentId")) {
      yield* sql`ALTER TABLE deployments ADD COLUMN secondParentDeploymentId TEXT REFERENCES deployments(deploymentId)`;
    }
    yield* sql`CREATE TABLE IF NOT EXISTS instance (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT NOT NULL
    ) STRICT`;
    yield* sql`CREATE TABLE IF NOT EXISTS deployment_specifications (
      deploymentId TEXT PRIMARY KEY NOT NULL REFERENCES deployments(deploymentId),
      version INTEGER NOT NULL,
      specification TEXT NOT NULL
    ) STRICT`;
    yield* sql`CREATE TABLE IF NOT EXISTS composition_apps (
      appId TEXT PRIMARY KEY NOT NULL, appName TEXT NOT NULL,
      repositoryId TEXT, active INTEGER NOT NULL
    ) STRICT`;
    yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS composition_app_names ON composition_apps(appName) WHERE active = 1`;
    yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS composition_app_sources ON composition_apps(repositoryId) WHERE active = 1 AND repositoryId IS NOT NULL`;
    yield* sql`CREATE TABLE IF NOT EXISTS composition_services (
      serviceId TEXT PRIMARY KEY NOT NULL, appId TEXT NOT NULL,
      serviceName TEXT NOT NULL, repositoryId TEXT NOT NULL,
      selector TEXT NOT NULL, active INTEGER NOT NULL,
      UNIQUE(repositoryId, selector)
    ) STRICT`;
    yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS composition_service_names ON composition_services(appId, serviceName) WHERE active = 1`;
    yield* sql`CREATE TABLE IF NOT EXISTS deployment_compositions (
      deploymentId TEXT PRIMARY KEY NOT NULL, appId TEXT NOT NULL,
      serviceId TEXT NOT NULL, snapshot TEXT NOT NULL
    ) STRICT`;
    yield* sql`CREATE TABLE IF NOT EXISTS deployment_connections (
      consumerId TEXT NOT NULL, producerId TEXT NOT NULL,
      active INTEGER NOT NULL, PRIMARY KEY(consumerId, producerId)
    ) STRICT`;
    yield* sql`CREATE INDEX IF NOT EXISTS deployment_connection_producers ON deployment_connections(producerId, active)`;
    yield* sql`CREATE TABLE IF NOT EXISTS deployment_removals (
      deploymentId TEXT PRIMARY KEY NOT NULL, finished INTEGER NOT NULL DEFAULT 0
    ) STRICT`;
    yield* sql`CREATE TABLE IF NOT EXISTS deployment_publications (
      deploymentId TEXT PRIMARY KEY NOT NULL REFERENCES deployments(deploymentId)
    ) STRICT`;
    const readComposition = Effect.fnUntraced(function* (deploymentId: string) {
      const [row] =
        yield* sql`SELECT snapshot FROM deployment_compositions WHERE deploymentId = ${deploymentId}`;
      return row === undefined
        ? undefined
        : (yield* Schema.decodeUnknownEffect(CompositionRow)(row)).snapshot;
    });
    const retireEmptyApps = sql`UPDATE composition_apps SET active = 0 WHERE active = 1
      AND NOT EXISTS (SELECT 1 FROM composition_services s WHERE s.appId = composition_apps.appId AND s.active = 1)`;
    const assertRemovable = Effect.fnUntraced(function* (deploymentId: string) {
      const pins =
        yield* sql`SELECT consumerId FROM deployment_connections WHERE producerId = ${deploymentId} AND active = 1 LIMIT 1`;
      if (pins.length > 0) {
        return yield* new CompositionFailure({
          message:
            "Deployment is still used by another deployment. Clean up its consumers first.",
        });
      }
      return undefined;
    });
    const resolveApp = Effect.fnUntraced(function* ({
      repositoryId,
      repositoryName,
      intent,
    }: typeof ResolveInput.Type) {
      const defaultName = `repo-${repositoryName.replaceAll(/[^A-Za-z0-9_.-]/gu, "-") || "repository"}-${repositoryId}`;
      const appName = intent.app ?? defaultName;
      const apps =
        intent.app === undefined
          ? yield* sql`SELECT appId, appName, repositoryId FROM composition_apps WHERE repositoryId = ${repositoryId} AND active = 1`
          : yield* sql`SELECT appId, appName, repositoryId FROM composition_apps WHERE appName = ${appName} AND active = 1`;
      const [appRow] = apps;
      const app =
        appRow === undefined
          ? {
              appId: randomUUID(),
              appName,
              repositoryId: intent.app === undefined ? repositoryId : null,
            }
          : yield* Schema.decodeUnknownEffect(AppRow)(appRow);
      if (intent.app !== undefined && app.repositoryId !== null) {
        return yield* new CompositionFailure({
          message:
            "This app name belongs to an automatic repository app. Choose another app name.",
        });
      }
      if (appRow === undefined) {
        const collision =
          yield* sql`SELECT appId FROM composition_apps WHERE appName = ${appName} AND active = 1`;
        if (collision.length > 0) {
          return yield* new CompositionFailure({
            message:
              "Automatic app name is already registered. Choose an explicit app name.",
          });
        }
        yield* sql`INSERT INTO composition_apps (appId, appName, repositoryId, active) VALUES (${app.appId}, ${app.appName}, ${app.repositoryId}, 1)`;
      }
      return app;
    });
    const resolveComposition = Effect.fnUntraced(function* (
      input: typeof ResolveInput.Type,
      url: (deploymentId: string) => string
    ) {
      const removing =
        yield* sql`SELECT deploymentId FROM deployment_removals WHERE deploymentId = ${input.deploymentId}`;
      if (removing.length > 0) {
        return yield* new CompositionFailure({
          message:
            "This deployment is being removed or has been removed. Create a new deployment instead.",
        });
      }
      const existing = yield* readComposition(input.deploymentId);
      if (existing !== undefined) {
        return existing;
      }
      const decoded = yield* Schema.decodeEffect(ResolveInput)(input);
      const { deploymentId, repositoryId, intent } = decoded;
      const deployment =
        yield* sql`SELECT deploymentId FROM deployments WHERE deploymentId = ${deploymentId} AND repositoryId = ${repositoryId}
        AND NOT EXISTS (SELECT 1 FROM deployment_removals WHERE deploymentId = ${deploymentId})`;
      if (deployment.length === 0) {
        return yield* new CompositionFailure({
          message:
            "Record an available deployment before resolving its services.",
        });
      }
      const app = yield* resolveApp(decoded);
      const [sourceRow] =
        yield* sql`SELECT serviceId, appId, serviceName, repositoryId, selector FROM composition_services WHERE repositoryId = ${repositoryId} AND selector = ${intent.selector}`;
      const source =
        sourceRow === undefined
          ? undefined
          : yield* Schema.decodeUnknownEffect(ServiceRow)(sourceRow);
      const serviceId = source?.serviceId ?? randomUUID();
      const collision =
        yield* sql`SELECT serviceId FROM composition_services WHERE appId = ${app.appId} AND serviceName = ${intent.service} AND active = 1 AND serviceId != ${serviceId}`;
      if (collision.length > 0) {
        return yield* new CompositionFailure({
          message: `Service ${intent.service} is registered to another source. Choose a different service name or selector.`,
        });
      }
      yield* sql`INSERT INTO composition_services (serviceId, appId, serviceName, repositoryId, selector, active)
        VALUES (${serviceId}, ${app.appId}, ${intent.service}, ${repositoryId}, ${intent.selector}, 1)
        ON CONFLICT(repositoryId, selector) DO UPDATE SET appId = excluded.appId, serviceName = excluded.serviceName, active = 1`;
      const references = new Map<string, string | undefined>();
      for (const ref of [
        ...intent.depends_on,
        ...Object.values(intent.bindings.build),
        ...Object.values(intent.bindings.runtime),
      ]) {
        const previous = references.get(ref.service);
        if (
          previous !== undefined &&
          ref.deploymentId !== undefined &&
          previous !== ref.deploymentId
        ) {
          return yield* new CompositionFailure({
            message: `Service ${ref.service} has conflicting deployment selections.`,
          });
        }
        references.set(ref.service, ref.deploymentId ?? previous);
      }
      const pins: { service: string; deploymentId: string }[] = [];
      for (const [service, explicitId] of [...references].toSorted(([a], [b]) =>
        a.localeCompare(b)
      )) {
        if (service === intent.service) {
          return yield* new CompositionFailure({
            message:
              "A service cannot depend on itself. Choose another producer service.",
          });
        }
        const producers = yield* sql`SELECT d.deploymentId FROM deployments d
          JOIN deployment_compositions c ON c.deploymentId = d.deploymentId
          JOIN composition_services s ON s.serviceId = c.serviceId
          WHERE c.appId = ${app.appId} AND s.appId = ${app.appId} AND s.serviceName = ${service} AND s.active = 1
          AND json_extract(c.snapshot, '$.serviceName') = ${service}
          AND d.status = 'ready' AND (${explicitId ?? null} IS NULL OR d.deploymentId = ${explicitId ?? null})
          AND NOT EXISTS (SELECT 1 FROM deployment_removals r WHERE r.deploymentId = d.deploymentId)
          ORDER BY d.createdAt DESC, d.deploymentId DESC LIMIT 1`;
        const [producerRow] = producers;
        if (producerRow === undefined) {
          return yield* new CompositionFailure({
            message: `Deploy or start service ${service} in app ${app.appName} first; the requested ready producer is unavailable.`,
          });
        }
        const producer = yield* Schema.decodeUnknownEffect(
          Schema.Struct({ deploymentId: Schema.String.check(Schema.isUUID(4)) })
        )(producerRow);
        const cycles = yield* sql`WITH RECURSIVE dependencies(id) AS (
          SELECT ${producer.deploymentId} UNION SELECT p.producerId FROM deployment_connections p JOIN dependencies x ON p.consumerId = x.id WHERE p.active = 1
        ) SELECT x.id FROM dependencies x JOIN deployment_compositions c ON c.deploymentId = x.id WHERE c.serviceId = ${serviceId}`;
        if (cycles.length > 0) {
          return yield* new CompositionFailure({
            message:
              "Service dependencies would create a cycle. Remove the circular dependency.",
          });
        }
        pins.push({ service, deploymentId: producer.deploymentId });
      }
      const values = new Map(
        pins.map((pin) => [pin.service, url(pin.deploymentId)])
      );
      const bindings = (phase: CompositionIntent["bindings"]["build"]) =>
        Object.fromEntries(
          Object.entries(phase).map(([key, binding]) => [
            key,
            values.get(binding.service),
          ])
        );
      const composition = yield* Schema.decodeUnknownEffect(CompositionSchema)({
        appId: app.appId,
        appName: app.appName,
        serviceId,
        serviceName: intent.service,
        root: intent.root,
        selector: intent.selector,
        pins,
        build: bindings(intent.bindings.build),
        runtime: bindings(intent.bindings.runtime),
      });
      const snapshot = yield* Schema.encodeEffect(
        Schema.fromJsonString(CompositionSchema)
      )(composition);
      yield* sql`INSERT INTO deployment_compositions (deploymentId, appId, serviceId, snapshot) VALUES (${deploymentId}, ${app.appId}, ${serviceId}, ${snapshot})`;
      for (const pin of pins) {
        yield* sql`INSERT INTO deployment_connections (consumerId, producerId, active) VALUES (${deploymentId}, ${pin.deploymentId}, 1)`;
      }
      yield* retireEmptyApps;
      return composition;
    });
    const specificationRows = (deploymentId: string) =>
      sql`SELECT version, specification FROM deployment_specifications WHERE deploymentId = ${deploymentId}`;
    const select = sql`SELECT deploymentId, repositoryId, commitSha AS "commit", parentDeploymentId,
      secondParentDeploymentId, worktree, status, stage, displayName, source, lifecycle, serviceSelector, createdAt FROM deployments`;
    const markStatus = (
      deploymentId: string,
      status: string,
      stage: DeployStage | null
    ) =>
      sql`UPDATE deployments SET status = ${status}, stage = ${stage} WHERE deploymentId = ${deploymentId}`;
    return {
      resolveComposition: (input, url) =>
        sql.withTransaction(resolveComposition(input, url)),
      readComposition,
      releaseConnections: (deploymentId) =>
        Effect.asVoid(
          sql`UPDATE deployment_connections SET active = 0 WHERE consumerId = ${deploymentId}`
        ),
      assertRemovable: (deploymentId) =>
        sql.withTransaction(assertRemovable(deploymentId)),
      beginRemoval: (deploymentId) =>
        sql.withTransaction(
          Effect.gen(function* () {
            yield* assertRemovable(deploymentId);
            yield* sql`INSERT INTO deployment_removals (deploymentId) VALUES (${deploymentId}) ON CONFLICT DO NOTHING`;
          })
        ),
      finishRemoval: (deploymentId) =>
        sql.withTransaction(
          Effect.gen(function* () {
            yield* assertRemovable(deploymentId);
            yield* sql`INSERT INTO deployment_removals (deploymentId, finished) VALUES (${deploymentId}, 1)
          ON CONFLICT(deploymentId) DO UPDATE SET finished = 1`;
            yield* sql`UPDATE deployment_connections SET active = 0 WHERE consumerId = ${deploymentId}`;
          })
        ),
      pendingRemovals: Effect.gen(function* () {
        const rows =
          yield* sql`${select} WHERE deploymentId IN (SELECT deploymentId FROM deployment_removals WHERE finished = 0) ORDER BY createdAt, deploymentId`;
        const decoded = yield* Schema.decodeUnknownEffect(
          Schema.Array(StoredDeployment)
        )(rows);
        return decoded.map(normalizeDeployment);
      }),
      publications: Effect.gen(function* () {
        const rows =
          yield* sql`SELECT deploymentId FROM deployment_publications ORDER BY deploymentId`;
        return yield* Schema.decodeUnknownEffect(
          Schema.Array(Schema.Struct({ deploymentId: Schema.String }))
        )(rows);
      }),
      publish: (deploymentId) =>
        sql`INSERT INTO deployment_publications (deploymentId) VALUES (${deploymentId})
          ON CONFLICT(deploymentId) DO NOTHING`.pipe(Effect.asVoid),
      unpublish: (deploymentId) =>
        sql`DELETE FROM deployment_publications WHERE deploymentId = ${deploymentId}`.pipe(
          Effect.asVoid
        ),
      removeService: (serviceId) =>
        sql.withTransaction(
          Effect.gen(function* () {
            const live =
              yield* sql`SELECT d.deploymentId FROM deployments d JOIN deployment_compositions c ON c.deploymentId = d.deploymentId
          WHERE c.serviceId = ${serviceId} AND ((d.status IN ('ready', 'preparing') AND NOT EXISTS (SELECT 1 FROM deployment_removals r WHERE r.deploymentId = d.deploymentId AND r.finished = 1))
            OR EXISTS (SELECT 1 FROM deployment_connections p WHERE p.active = 1 AND (p.consumerId = d.deploymentId OR p.producerId = d.deploymentId))) LIMIT 1`;
            if (live.length > 0) {
              return yield* new CompositionFailure({
                message:
                  "Clean up the service deployments and their consumers before removing this service.",
              });
            }
            yield* sql`UPDATE composition_services SET active = 0 WHERE serviceId = ${serviceId}`;
            yield* retireEmptyApps;
            return undefined;
          })
        ),
      listApps: Effect.flatMap(
        sql`SELECT appId, appName, repositoryId FROM composition_apps WHERE active = 1 ORDER BY appName, appId`,
        Schema.decodeUnknownEffect(Schema.Array(AppRow))
      ),
      listServices: Effect.flatMap(
        sql`SELECT serviceId, appId, serviceName, repositoryId, selector FROM composition_services WHERE active = 1 ORDER BY appId, serviceName, serviceId`,
        Schema.decodeUnknownEffect(Schema.Array(ServiceRow))
      ),
      record: (input: NewDeployment) =>
        Effect.gen(function* () {
          const deployment =
            yield* Schema.decodeEffect(NewDeploymentSchema)(input);
          yield* sql`INSERT INTO deployments
            (deploymentId, repositoryId, commitSha, parentDeploymentId, secondParentDeploymentId, worktree, source, lifecycle, serviceSelector, status, stage, createdAt)
            VALUES (${deployment.deploymentId}, ${deployment.repositoryId}, ${deployment.commit},
              ${deployment.parentDeploymentId}, ${deployment.secondParentDeploymentId}, ${deployment.worktree}, ${deployment.source}, ${deployment.lifecycle}, ${deployment.serviceSelector ?? null}, 'preparing', NULL, ${new Date().toISOString()})
            ON CONFLICT(deploymentId) DO NOTHING`;
        }),
      rename: (deploymentId: string, displayName: string) =>
        Effect.gen(function* () {
          const rows =
            yield* sql`UPDATE deployments SET displayName = ${displayName}
            WHERE deploymentId = ${deploymentId} RETURNING deploymentId`;
          return rows.length > 0;
        }),
      markReady: (deploymentId: string) =>
        markStatus(deploymentId, "ready", null),
      markFailed: (deploymentId: string, stage: DeployStage) =>
        markStatus(deploymentId, "failed", stage),
      markDegraded: (deploymentId: string, stage: DeployStage) =>
        markStatus(deploymentId, "degraded", stage),
      read: (deploymentId: string) =>
        Effect.gen(function* () {
          const [row] =
            yield* sql`${select} WHERE deploymentId = ${deploymentId} AND NOT EXISTS (SELECT 1 FROM deployment_removals r WHERE r.deploymentId = deployments.deploymentId AND r.finished = 1)`;
          return row === undefined
            ? undefined
            : yield* Schema.decodeUnknownEffect(StoredDeployment)(row).pipe(
                Effect.map(normalizeDeployment)
              );
        }),
      readSpecification: (deploymentId: string) =>
        Effect.gen(function* () {
          const [row] = yield* specificationRows(deploymentId);
          return row === undefined
            ? undefined
            : (yield* Schema.decodeUnknownEffect(SpecificationRow)(row))
                .specification;
        }),
      recordSpecification: (
        deploymentId: string,
        specification: DeploymentSpecification
      ) =>
        Effect.gen(function* () {
          const encoded = yield* Schema.encodeEffect(SpecificationRow)({
            version: 1,
            specification,
          });
          yield* sql`INSERT INTO deployment_specifications (deploymentId, version, specification)
            VALUES (${deploymentId}, ${encoded.version}, ${encoded.specification})
            ON CONFLICT(deploymentId) DO NOTHING`;
          const [row] = yield* specificationRows(deploymentId);
          return (yield* Schema.decodeUnknownEffect(SpecificationRow)(row))
            .specification;
        }),
      list: Effect.gen(function* () {
        const rows =
          yield* sql`${select} WHERE NOT EXISTS (SELECT 1 FROM deployment_removals r WHERE r.deploymentId = deployments.deploymentId) ORDER BY createdAt, deploymentId`;
        const deployments: Deployment[] = [];
        let unreadable = 0;
        for (const row of rows) {
          const decoded = yield* Effect.exit(
            Schema.decodeUnknownEffect(StoredDeployment)(row).pipe(
              Effect.map(normalizeDeployment)
            )
          );
          if (Exit.isSuccess(decoded)) {
            deployments.push(decoded.value);
          } else {
            unreadable += 1;
          }
        }
        return { deployments, unreadable };
      }),
      appPort: Effect.gen(function* () {
        const [row] =
          yield* sql`SELECT value FROM instance WHERE key = ${APP_PORT}`;
        if (row === undefined) {
          return undefined;
        }
        const decoded = yield* Schema.decodeUnknownEffect(
          Schema.Struct({ value: Schema.String })
        )(row);
        return yield* Schema.decodeEffect(PortSchema)(decoded.value);
      }),
      setAppPort: (port: number) =>
        Effect.gen(function* () {
          const value = yield* Schema.encodeUnknownEffect(PortSchema)(port);
          yield* sql`INSERT INTO instance (key, value) VALUES (${APP_PORT}, ${value})
            ON CONFLICT(key) DO UPDATE SET value = excluded.value`;
        }),
    } satisfies StoreService;
  });
