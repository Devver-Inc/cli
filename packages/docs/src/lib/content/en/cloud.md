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

Share the printed URL with teammates. `--open` currently works only for local deployments. To return to local mode, attach to your local server's control URL. `devver detach` clears either selection.
