<script>
	import CodeBlock from '../../molecules/CodeBlock.svelte';
</script>

## Run locally

Attach a local server once, then deploy a committed revision from your working directory.

<h3 id="local-example">Example</h3>

```sh
devver new server demo
cd /path/to/your/site
devver deploy --open
```

Open `devver` to browse previous deployments. The server stays attached for future commands; use `devver server status` to inspect it.

Local deployments run with your user account’s permissions. Only deploy code you trust.
