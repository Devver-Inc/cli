<script>
	import CodeBlock from '../../molecules/CodeBlock.svelte';
</script>

## Secrets

<h3 id="secrets-configuration">Configuration</h3>

Déclarez les références sous `process.secrets` dans `.devver.yaml` :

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
