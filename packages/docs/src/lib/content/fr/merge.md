<script>
	import CodeBlock from '../../molecules/CodeBlock.svelte';
</script>

## Fusionner deux versions

Combinez deux déploiements locaux prêts sans modifier votre copie de travail.

<h3 id="merge-example">Exemple</h3>

```sh
devver merge <premier-id> <second-id>
```

Le résultat devient un nouveau nœud avec deux parents dans l'historique des déploiements. Cela ne fusionne pas les branches Git.
