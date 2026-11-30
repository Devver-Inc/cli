<script>
	import CodeBlock from '../../molecules/CodeBlock.svelte';
</script>

## Merge two versions

Combine two ready local deployments without changing your checkout.

<h3 id="merge-example">Example</h3>

```sh
devver merge <first-id> <second-id>
```

The result becomes a new node with two parents in the deployment history. This does not merge Git branches.
