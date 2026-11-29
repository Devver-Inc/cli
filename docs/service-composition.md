# Service composition

Local servers can deploy several services that make up one application: a frontend, a backend, a docs page and so on. Services declare their app membership, readiness dependencies and output bindings in the committed `.devver.yaml`; services can live in one repository or in several. One deployment is always one deployed version of one service, never the app as a whole.

This page documents the local behavior. Cloud deployments reject multi-service configuration for now.

For a working two-repository example and reusable orb services, see [Try service composition](../examples/service-composition/README.md).

## Vocabulary

An **organization** contains **projects**. A project contains **apps**. An app groups **services** (a backend, a frontend, a docs page). A **deployment** is one deployed version of one service. A local server has exactly one implicit project and one or more apps.

An app is a logical grouping, not network isolation or automatic DNS. Services of one app get separate loopback URLs; cross-origin browser requests remain the application's responsibility.

## Configuring a service

### Single-service repository

```yaml
app: poopeedoo
service: backend
process:
  run: node server.mjs
```

`app` is optional. Omitting it places the service in an automatic app named `repo-<repository-name>-<repository-id>` for this repository; repeated deployments reuse it. `service` is also optional and defaults to `default`. Legacy configs without any composition fields keep deploying exactly as before.

### Several services in one repository (monorepo)

```yaml
services:
  api:
    root: api
    process:
      run: node server.mjs
  docs:
    root: docs
    static: {}
    depends_on: [api]
```

Each entry carries its own `root` (relative, must stay inside the repository) and exactly one of `static` or `process`. Deploy one service with:

```sh
devver deploy --service api
```

A multi-service config without `--service` fails and lists the available services. A single-service config needs no selector. Merging stays available per deployment: two revisions merge only when they belong to the same repository and the same service selector.

### App and service names

Names must match `[A-Za-z0-9][A-Za-z0-9_.-]*`. Service names are unique within their app; app names are unique within the project. A name that belongs to an automatic repository app cannot be reused as an explicit app name.

## Linking services

`depends_on` names services in the same app. Unqualified names resolve inside the declared app; cross-app links are not supported yet.

```yaml
app: poopeedoo
service: frontend
depends_on: [backend]
process:
  build: node build.mjs
  run: node server.mjs
```

### Bindings

A binding injects a producer's public URL as an environment value. It implies the readiness dependency, so the producer must be ready before the consumer's build or run starts:

```yaml
app: poopeedoo
service: frontend
bindings:
  build:
    VITE_API_URL:
      service: backend
      output: url
  runtime:
    API_URL:
      service: backend
      output: url
process:
  build: node build.mjs
  run: node server.mjs
```

`url` is currently the only output. Build bindings are injected into the build command's environment; runtime bindings into the running process. The consumer never shares the producer's process or filesystem.

Environment names must be safe POSIX names and cannot override `HOST`, `HOSTNAME`, `PORT`, `NODE_*`, `LD_*` or similar runtime-critical variables.

### Which producer a consumer gets

When a consumer deploys without pinning a producer, it binds the **newest ready deployment** of that service in the app (deterministic persisted creation order). The resolved producer ID is frozen in the deployment record before any workload runs: restarts, later producer deployments and retries never re-resolve or retarget an existing consumer.

To bind a specific version instead, name it:

```yaml
depends_on:
  - service: backend
    deploymentId: 0fe217e3-e8fc-42d6-b600-a9df07489757
```

The explicit deployment must belong to the requested service and app.

When no ready producer exists, the deployment fails with a config error naming the service to deploy first. Devver never implicitly deploys, clones or starts a dependency.

## Removing deployments, services and apps

```sh
devver remove <deploymentId>       # remove one deployment
devver service remove <serviceId>  # remove an empty service record
```

- Removing a deployment that another deployment still consumes is refused; remove the consumers first.
- Removing a producer leaves existing consumers untouched with their frozen pins. A later unpinned consumer binds the newest remaining ready producer.
- `devver service remove` requires that the service has no live deployments and no active connections.
- Removing a service's last record retires the app if it becomes empty. Retirement is metadata-only: historical deployments, links and identities stay readable; nothing is deleted.

`devver server status` prints each deployment as `app/service` with its pinned dependencies, so you can see the composition before removing anything.

## Secrets with fnox

Process services can receive secrets at runtime through [fnox](https://fnox.dev) with age-only encrypted configuration committed to the repository:

```yaml
app: poopeedoo
service: backend
process:
  run: node server.mjs
  secrets:
    provider: fnox
    config: fnox.toml
```

The committed file must be an age-encrypted fnox config (every secret value is an `age-encryption.org/v1` payload, providers age-only). The age identity lives outside the checkout in an owner-only file, by default `~/.config/devver/fnox/age.txt`; the server runs fnox with a clean environment and an isolated per-deployment `FNOX_CONFIG_DIR`, so secrets reach only the run process. They are never injected into install or build commands and never written to manifests, worktrees, command arguments, logs or error responses. Devver does not provision databases or other secret consumers; it only injects what the committed config decrypts to at runtime.

## Limitations

- Local servers only; cloud deployments reject multi-service configuration.
- No cross-app dependencies and no app-wide atomic rollout.
- `url` is the only bindable output; database credentials come through fnox, not bindings.
- A missing or stopped dependency fails the deployment; nothing is auto-deployed.
- Local deployments run unsandboxed with your user's permissions.
