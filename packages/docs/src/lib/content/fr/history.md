<script>
  import CodeBlock from '../../molecules/code-block.svelte';
</script>

## Suivre l'historique

La TUI parcourt les déploiements individuels et leur filiation Git. Ouvrez-la explicitement ; `devver` sans argument affiche l'aide.

<h3 id="history-example">Exemple</h3>

```sh
devver tui
```

Naviguez avec les flèches ou `h/j/k/l`. Utilisez `d` pour les détails, `o` pour ouvrir une URL prête, `c` pour la copier et `r` pour renommer. `v` sélectionne deux déploiements prêts et `m` les fusionne explicitement ; `1` et `2` mènent aux parents de la fusion.

Dans un dépôt Git, la liste comprend ce dépôt et les services des mêmes apps dans les autres dépôts. Hors Git, elle peut afficher tous les déploiements du serveur attaché. Les anciens serveurs sans métadonnées d'app gardent le filtrage par dépôt.

Les déploiements sont regroupés par app, avec des noms de services et des flèches de dépendances. La sélection et les détails montrent les déploiements producteurs exactement épinglés et leurs URL disponibles, pas le producteur le plus récent. Les lignes dans chaque app représentent toujours la filiation Git, séparément des dépendances de services.

La TUI ne crée pas d'apps, ne modifie pas les liaisons et ne déploie pas une app multi-service liée. Utilisez le YAML commité et les commandes CLI pour la [composition](#composition).
