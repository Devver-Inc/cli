<script>
	import CodeBlock from '../../molecules/CodeBlock.svelte';
</script>

## Suivre l'historique

Chaque nœud de l'interface du terminal est une révision déployée. Les lignes indiquent d'où elle vient et où elle mène ensuite.

<h3 id="history-example">Exemple</h3>

```text
deployments
▸ ●  hello
  ├ from ↑ root · no parent
  ├ url  http://localhost:57830/
  ╰ next Merge Devver deployments
  ●  Step 1
  ◆  Merge Devver deployments  ⋈ merged here
```

Déplacez-vous entre les nœuds pour inspecter leurs URL et leurs relations. Le nœud courant est plus clair ; le reste de l'arbre reste discret.
