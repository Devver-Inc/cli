<script>
	import CodeBlock from '../../molecules/code-block.svelte';
</script>

## Merge two versions

Combine two ready local deployments of the same repository and service without changing your checkout. Git 2.38 or newer is required.

<h3 id="merge-example">Example</h3>

```sh
devver merge <first-id> <second-id>
```

The server creates a Git merge commit in its own bare repository and a new deployment with both parents. Neither source deployment nor your checkout changes. Conflicts, identical revisions and unrelated histories create no deployment. This is Git lineage, not service composition.
