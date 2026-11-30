<script>
	import CodeBlock from '../../molecules/CodeBlock.svelte';
</script>

## Secrets

Give a local process access to secrets from 1Password or AWS Secrets Manager without copying their values into your repository or Devver's stored state.

This is a development feature in `feat/local-secrets`, not a promise of support in an installed release. It requires a server build containing provider support. Existing supervised servers keep their pinned build when you update the CLI.

<h3 id="secrets-example">Example</h3>

Declare references under `process.secrets` in `.devver.yaml`:

```yaml
process:
  run: node app.mjs
  secrets:
    API_KEY:
      provider: 1password
      reference: op://Development/backend/api-key
    SERVICE_TOKEN:
      provider: aws-secrets-manager
      reference: development/service-token
      region: us-east-1
```

Use your application's run command. The application reads `API_KEY` and `SERVICE_TOKEN` from its environment. Commit the references with your application; never put secret values or provider credentials in the recipe.

### Provider access

- **1Password:** install the `op` CLI on the server's `PATH`. A reference names a vault, item and field: `op://vault/item/field`, or `op://vault/item/section/field`. The server needs a non-interactive session or service-account credential. Biometric prompts are disabled.
- **AWS Secrets Manager:** provide a secret name or ARN and its region. Resolution uses the AWS credentials available to the server and requires permission to read that secret.

Devver packages its own pinned Fnox binary. You do not need to install Fnox globally, and your project's own Fnox configuration remains independent. A supervised server does not automatically inherit your terminal's authenticated session.

### Try the development build

From the CLI source checkout, build and start a foreground server in a terminal with provider access:

```sh
bun run build
bun run packages/server/src/index.ts secrets-demo
```

Leave it running. In another terminal, enter your application's Git checkout, commit its code and `.devver.yaml`, then use the built CLI. Replace the paths and control URL below:

```sh
DEVVER=/path/to/devver-cli-secrets/devver
"$DEVVER" attach http://127.0.0.1:PORT/api/v1
"$DEVVER" deploy
```

The foreground server prints the control URL to use. Open the deployment URL printed by `deploy` to test your application.

### Rotation and unavailable providers

References resolve on every process start, including after a server restart. Devver does not poll providers or restart a running application when a secret rotates. The application keeps the value it started with until its next restart.

To pick up a rotated value in this development setup, stop the foreground server with Ctrl-C and start it again with the same name and state directories. Existing deployments resolve their references again. There is no `devver restart` command in this slice.

If a vault is locked, credentials are missing or a required provider is unreachable, startup fails at the `secrets` stage. There is no stored value to fall back to. An existing deployment degraded at that stage is retried on the next server start after access is restored. Provider-backed processes have no automatic supervisor retry loop.

### Current limits

These references are runtime-only: install and build commands do not receive their resolved values. Static deployments, local `.env` persistence, secret overrides and provider-backed build grants are not included. Runtime and resolver controls such as `HOST`, `PORT`, `PATH`, `NODE_OPTIONS` and `FNOX_*` cannot be declared as provider-backed secrets.

The development flow was verified on macOS with real Fnox and a fake `op` provider. Real provider credentials, Linux runtime behavior and provider access under system supervision remain unverified. Local deployments still run with your user's permissions, not in a sandbox.
