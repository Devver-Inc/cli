<script>
  import CodeBlock from '../../molecules/code-block.svelte';
</script>

## Share in the cloud

Cloud needs an account, a project and an existing reviewed `.devver.yaml`. Unlike local initialization, `devver init` does not generate cloud configuration. Service composition is local-only.

<h3 id="cloud-example">Example</h3>

```sh
devver cloud
devver auth login
devver project list
devver deploy
```

For v0.2 testing, login uses `https://auth.dev.devver.app/` with the registered dev CLI application and the `https://share.dev.devver.app/api` resource. No environment variable is needed. `DEVVER_LOGTO_ENDPOINT` selects another HTTPS origin; `DEVVER_LOGTO_APP_ID` is required for an unregistered endpoint. The legacy `DEVVER_AUTH_ENDPOINT` alias uses the same application mapping and takes precedence when nonempty. These settings do not change the cloud API URL.

Share the printed URL with teammates. `--open` currently works only for local deployments. To return to local mode, attach to your local server's control URL. `devver detach` clears either selection.
