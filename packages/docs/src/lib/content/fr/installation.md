<script>
  import CodeBlock from '../../molecules/code-block.svelte';
</script>

# Installation

Installez la CLI pour déployer votre code et connecter les services d'une app.

<h3 id="installation-example">Exemple</h3>

```sh
npm install -g @devver-inc/cli@nightly
devver --version
```

Les apps et les services liés nécessitent actuellement le canal `nightly` de `develop` ; le paquet npm stable ne les contient pas encore. Consultez les tags avec `npm view @devver-inc/cli dist-tags`.

### Prérequis

Les paquets natifs prennent en charge macOS Apple Silicon et Linux x64. Les publications Windows sont suspendues. Git est nécessaire au déploiement. Node/npm servent à installer le paquet, pas à exécuter la CLI native ou son serveur. Une application avec processus a toujours besoin de son runtime et de son gestionnaire de paquets.

Les archives autonomes sont disponibles sur [GitHub Releases](https://github.com/Devver-Inc/cli/releases). Choisissez une nightly pour les apps et les services liés, et conservez l'arborescence, notamment `servers/<version>/devver-server`.

### Mises à jour et versions

Les installations npm globales stable/nightly utilisent `devver --update`. Pour passer de stable à nightly, utilisez la commande d'installation ci-dessus. Les archives et builds source ne se mettent pas à jour automatiquement. Homebrew stable utilise `brew update && brew upgrade devver-cli`.

Les versions de la CLI et du serveur doivent être strictement identiques. Les serveurs supervisés conservent leur binaire et leur environnement après une mise à jour de la CLI. Utilisez un nouveau nom de serveur pour un nouveau build.

Si `devver --version` reste ancien, vérifiez `command -v devver`, `npm prefix -g` et `npm ls -g --depth=0`. Un paquet global installé directement, `@devver-inc/cli-darwin-arm64` ou `@devver-inc/cli-linux-x64`, peut masquer la dépendance imbriquée de la CLI. Désinstallez ce paquet ancien avec le même préfixe npm, réinstallez la nightly et vérifiez la version.

`devver` sans argument affiche l'aide. Utilisez `devver tui` pour parcourir les déploiements.
