<script>
  import CodeBlock from '../../molecules/code-block.svelte';
</script>

## Apps et services

Une app regroupe des services qui vont ensemble, comme un frontend et son backend. Ils peuvent vivre dans un seul dépôt ou plusieurs dépôts. Donnez-leur le même nom `app` et un nom `service` distinct dans chaque configuration.

Un déploiement correspond à une version d'un service, pas à l'app entière. Déployez chaque service séparément et utilisez des liaisons pour les connecter. Les apps et les liaisons de services fonctionnent sur les serveurs locaux, pas dans le cloud.

<h3 id="composition-example">Exemple</h3>

Dans un dépôt backend, commitez cette configuration et un serveur qui écoute sur `HOST` et `PORT` fournis :

```yaml
app: demo
service: backend
process:
  run: node server.mjs
```

Déployez d'abord le backend. Puis, dans un dépôt frontend, commitez :

```yaml
app: demo
service: frontend
bindings:
  runtime:
    API_URL:
      service: backend
      output: url
process:
  run: node server.mjs
```

Depuis chaque dépôt, déployez sa révision commitée en commençant par le producteur :

```sh
devver deploy --verbose
devver server status
devver service list
```

Le frontend lit `API_URL` dans son environnement d'exécution. Une liaison implique une dépendance de disponibilité. Le producteur doit déjà être prêt sur ce serveur ; Devver ne déploie pas automatiquement les dépendances manquantes. Le consommateur épingle le producteur prêt le plus récent, sauf si un ID explicite est configuré. Redéployez le consommateur pour utiliser un producteur plus récent.

Les liaisons runtime ne sont pas automatiquement visibles dans le JavaScript du navigateur. Pour un frontend compilé, une liaison `build` peut fournir une variable comme `VITE_API_URL` à la compilation. L'application reste responsable des requêtes entre origines. `url` est la seule sortie utilisable.

### Plusieurs services dans un dépôt

```yaml
app: demo
services:
  api:
    root: api
    process:
      run: node server.mjs
  docs:
    root: docs
    static: {}
    depends_on: [api]
```

Commitez configuration et sources, puis déployez un service par commande :

```sh
devver deploy --service api
devver deploy --service docs
```

Les fichiers multi-service nécessitent `--service`. Les racines restent dans le dépôt, les dépendances dans l'app. `server status` affiche app/service et les IDs des dépendances épinglées. `service list` liste les services enregistrés. Il n'existe ni commande autonome `devver app` ni éditeur de composition dans la TUI.

Essayez l'[exemple complet à deux dépôts](https://github.com/Devver-Inc/cli/tree/develop/examples/service-composition) ou consultez la [référence de composition](https://github.com/Devver-Inc/cli/blob/develop/docs/service-composition.md).
