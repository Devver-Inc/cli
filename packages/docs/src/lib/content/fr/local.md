<script>
	import CodeBlock from '../../molecules/CodeBlock.svelte';
</script>

## Déployer en local

Attachez un serveur local une seule fois, puis déployez une révision validée depuis votre répertoire de travail.

<h3 id="local-example">Exemple</h3>

```sh
devver new server demo
cd /chemin/vers/votre/site
devver deploy --open
```

Ouvrez `devver` pour parcourir les déploiements précédents. Le serveur reste attaché pour les commandes suivantes ; utilisez `devver server status` pour l'inspecter.

Les déploiements locaux s'exécutent avec les permissions de votre compte utilisateur. Ne déployez que du code de confiance.
