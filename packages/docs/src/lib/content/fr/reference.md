<script>
	import CodeBlock from '../../molecules/code-block.svelte';
</script>

## Commandes

L'aide de la CLI fait foi pour les commandes et les options actuelles.

<h3 id="reference-example">Exemple</h3>

```sh
devver --help
devver server status
devver completions install
devver --completions zsh
```

`devver completions install` détecte votre shell, affiche les fichiers et les lignes de configuration à ajouter, puis demande confirmation avant toute écriture. Bash, Zsh et Fish sont pris en charge. Utilisez `--shell zsh` pour choisir le shell, `--dry-run` pour prévisualiser sans écrire, ou `--yes` pour appliquer sans interaction. Ouvrez ensuite un nouveau shell. Relancez la commande après une mise à jour ; les lignes de configuration ne sont pas dupliquées. L'installation npm ne modifie jamais la configuration du shell.

Zsh respecte `ZDOTDIR`. Les fichiers de complétion respectent `XDG_DATA_HOME` pour Bash et Zsh et `XDG_CONFIG_HOME` pour Fish. Fish ne nécessite aucune modification des fichiers de démarrage. `devver --completions <shell>` affiche toujours le script sur la sortie standard pour une configuration manuelle.
