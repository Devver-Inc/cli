<script>
	import CodeBlock from '../../molecules/code-block.svelte';
</script>

## Fusionner deux versions

Combinez deux déploiements locaux prêts du même dépôt et du même service sans modifier votre copie de travail. Git 2.38 ou plus récent est nécessaire.

<h3 id="merge-example">Exemple</h3>

```sh
devver merge <premier-id> <second-id>
```

Le serveur crée un commit de fusion Git dans son propre dépôt nu et un nouveau déploiement avec les deux parents. Il ne modifie ni votre copie de travail ni les déploiements sources. Les conflits, révisions identiques et historiques sans lien ne créent aucun déploiement. Il s'agit de filiation Git, pas de composition de services.
