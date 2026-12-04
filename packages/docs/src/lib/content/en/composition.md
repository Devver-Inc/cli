<script>
  import CodeBlock from '../../molecules/code-block.svelte';
</script>

## Apps and services

An app groups services that belong together, such as a frontend and its backend. They can live in one repository or several repositories. Give them the same `app` name and a distinct `service` name in each recipe.

One deployment is one version of one service, not the whole app. Deploy each service separately and use bindings to connect them. Apps and service bindings are available on local servers, not cloud.

<h3 id="composition-example">Example</h3>

In a backend repository, commit this recipe and a server that listens on the supplied `HOST` and `PORT`:

```yaml
app: demo
service: backend
process:
  run: node server.mjs
```

Deploy the backend first. Then, in a frontend repository, commit:

```yaml
app: demo
service: frontend
bindings:
  runtime:
    API_URL:
      service: backend
      output: url
process:
  run: node server.mjs
```

From each checkout, deploy its committed revision in producer-first order:

```sh
devver deploy --verbose
devver server status
devver service list
```

The frontend reads `API_URL` from its runtime environment. A binding implies readiness dependency. A producer must already be ready on this server; Devver does not deploy missing dependencies automatically. The consumer pins the newest ready producer unless an explicit producer ID is configured. Redeploy the consumer to use a newer producer.

Runtime bindings are not automatically visible in browser JavaScript. For compiled frontends, a `build` binding can supply a variable such as `VITE_API_URL` to the build command. Browser requests still need the application's own cross-origin handling. `url` is the only bindable output.

### Several services in one repository

```yaml
app: demo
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

Commit config and source, then deploy one service per invocation:

```sh
devver deploy --service api
devver deploy --service docs
```

Multi-service files require `--service`. Roots stay within the repository, and dependencies stay within the app. `server status` shows app/service names and pinned dependency IDs. `service list` lists registered services. There is no standalone `devver app` command and no TUI composition editor.

Try the [complete two-repository example](https://github.com/Devver-Inc/cli/tree/develop/examples/service-composition), or read the [composition reference](https://github.com/Devver-Inc/cli/blob/develop/docs/service-composition.md).
