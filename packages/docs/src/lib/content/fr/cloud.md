<script>
  import CodeBlock from '../../molecules/code-block.svelte';
</script>

## Partager dans le cloud

Le cloud nécessite un compte, un projet et un `.devver.yaml` existant et vérifié. Contrairement à l'initialisation locale, `devver init` ne génère pas de configuration cloud. La composition de services est réservée au local.

<h3 id="cloud-example">Exemple</h3>

```sh
devver cloud
devver auth login
devver project list
devver deploy
```

Partagez l'URL affichée avec votre équipe. `--open` fonctionne actuellement seulement en local. Pour revenir au local, attachez l'URL de contrôle de votre serveur. `devver detach` efface le choix de cible dans les deux modes.
