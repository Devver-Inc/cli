<script>
  import CodeBlock from '../../molecules/code-block.svelte';
</script>

## Secrets

The local server supports runtime secrets from committed, age-encrypted fnox configuration. The `devver secret set/list/delete` commands remain unsupported and fail.

<h3 id="secrets-example">Example</h3>

```yaml
process:
  run: node server.mjs
  secrets:
    provider: fnox
    config: fnox.toml
```

The fnox config must use age-only providers with encrypted secret values. Provision the age identity outside the checkout at `<instance-directory>/fnox/age.txt` as the server's user. On macOS and Linux, the instance is under `${XDG_DATA_HOME:-$HOME/.local/share}/devver/servers/<server-name>`, using the server's environment.

The `fnox` directory must be owned by that user with mode 0700; the identity must be a regular, non-symlinked file with mode 0600. No CLI command provisions or rotates it. Never commit a private identity or plaintext secrets.

Secrets reach only the run process, not install or build. Runtime injection is currently supported on macOS and Linux. Follow the [fnox provisioning reference](https://github.com/Devver-Inc/cli/blob/develop/docs/service-composition.md#secrets-with-fnox) before using this recipe.
