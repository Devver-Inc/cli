<script>
	import CodeBlock from '../../molecules/code-block.svelte';
</script>

## Commands

The CLI help is the source of truth for current commands and flags.

<h3 id="reference-example">Example</h3>

```sh
devver --help
devver server status
devver completions install
devver --completions zsh
```

`devver completions install` detects your shell, previews its file and startup-config changes, and asks before writing. Bash, Zsh and Fish are supported. Use `--shell zsh` to override detection, `--dry-run` to preview without writing, or `--yes` to apply non-interactively. Open a new shell afterwards. Rerun after upgrading; startup lines are not duplicated. npm install never changes shell config.

Zsh respects `ZDOTDIR`; completion files respect `XDG_DATA_HOME` for Bash and Zsh and `XDG_CONFIG_HOME` for Fish. Fish needs no startup-config changes. `devver --completions <shell>` still prints the script to stdout for manual setup.
