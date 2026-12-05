<script>
  import CodeBlock from '../../molecules/code-block.svelte';
</script>

## Follow the history

The TUI browses individual deployments and their Git lineage. Open it explicitly; bare `devver` shows help.

<h3 id="history-example">Example</h3>

```sh
devver tui
```

Use arrows or `h/j/k/l` to navigate, `d` for details, `o` to open a ready URL, `c` to copy it and `r` to rename a deployment. Use `v` to select two ready deployments and `m` for an explicit Git merge; `1` and `2` navigate merge parents.

Inside a Git checkout the list includes that repository and services sharing its apps across repositories. Outside Git it can show all deployments from the attached server. Older servers without app metadata keep repository-only filtering.

Deployments are grouped by app, with service labels and dependency arrows. Selected rows and details show the exact pinned producer deployments and their available URLs, not the newest producer. The lanes within each app still show Git ancestry, separately from service dependencies.

The TUI does not create apps, edit service bindings or deploy a linked multi-service app. Use committed YAML and CLI commands for [composition](#composition).
