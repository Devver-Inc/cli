<script>
	import CodeBlock from '../../molecules/CodeBlock.svelte';
</script>

## Follow the history

Each node in the terminal UI is a deployed revision. The lines show where it came from and where it goes next.

<h3 id="history-example">Example</h3>

```text
deployments
▸ ●  hello
  ├ from ↑ root · no parent
  ├ url  http://localhost:57830/
  ╰ next Merge Devver deployments
  ●  Step 1
  ◆  Merge Devver deployments  ⋈ merged here
```

Move between nodes to inspect their URLs and relationships. The current node is brighter; the rest of the tree stays quiet.
