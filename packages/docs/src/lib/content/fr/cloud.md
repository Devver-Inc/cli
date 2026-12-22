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

Pour les tests de la v0.2, la connexion utilise `https://auth.dev.devver.app/` avec l'application CLI de développement enregistrée et la ressource `https://share.dev.devver.app/api`. Aucune variable d'environnement n'est nécessaire. `DEVVER_LOGTO_ENDPOINT` sélectionne une autre origine HTTPS ; `DEVVER_LOGTO_APP_ID` est requis pour une origine non enregistrée. L'ancien alias `DEVVER_AUTH_ENDPOINT` utilise la même correspondance d'application et reste prioritaire lorsqu'il n'est pas vide. Ces réglages ne changent pas l'URL de l'API cloud.

Partagez l'URL affichée avec votre équipe. `--open` fonctionne actuellement seulement en local. Pour revenir au local, attachez l'URL de contrôle de votre serveur. `devver detach` efface le choix de cible dans les deux modes.
