<script>
  import CodeBlock from '../../molecules/code-block.svelte';
</script>

## Déployer en local

Créez et attachez un serveur supervisé une seule fois. Après une mise à jour, choisissez un nouveau nom, car les anciens serveurs conservent leur binaire épinglé.

Sous Linux, il faut systemd et une session utilisateur fonctionnelle. `systemctl --user status` doit pouvoir joindre le bus utilisateur. Ce bus manque souvent dans les conteneurs ou les sessions sans bureau. macOS utilise launchd.

<h3 id="local-example">Exemple</h3>

```sh
devver new server app-demo
```

Si vous avez déjà un dépôt Git avec un `index.html` commité à sa racine, placez-vous à cette racine. Sinon, créez ce petit site. Git doit connaître votre nom et votre adresse e-mail.

```sh
mkdir devver-demo
cd devver-demo
git init
printf '<h1>Hello from Devver</h1>\n' > index.html
git add index.html
git commit -m "Create demo site"
```

Initialisez, vérifiez et commitez la configuration avant de déployer :

```sh
devver init
git add .devver.yaml
git commit -m "Configure local deployment"
devver deploy --verbose --open
devver server status
devver tui
```

Pour ce site, `init` écrit `static: { directory: . }`. Le déploiement lit HEAD commité, y compris `.devver.yaml`, pas les modifications non commitées. `--verbose` affiche la progression ; `--open` ouvre l'URL locale prête. Vous pouvez aussi ouvrir l'URL affichée vous-même. Elle reste sur la boucle locale et n'est pas partageable avec une autre machine.

### Serveur au premier plan sans systemd

Le paquet npm installe aussi `devver-server`. Gardez ce processus ouvert dans un terminal :

```sh
devver-server app-demo-foreground 4310
```

Dans un autre terminal utilisant la même installation, attachez-le puis reprenez les étapes init, commit et déploiement :

```sh
devver attach http://127.0.0.1:4310/api/v1
devver server status
```

Choisissez un port libre si 4310 est occupé. Les archives fournissent `./servers/<version>/devver-server`. Ctrl-C arrête le processus ; relancez le même binaire avec le même nom et le même port pour réutiliser les déploiements enregistrés. `devver detach` efface seulement le choix de cible.

### Applications avec processus

Pour un projet reconnu à racine unique, `init` propose une commande de lancement, comme `npm run dev`, et demande confirmation. Une configuration valide existante est conservée ; une configuration invalide n'est pas écrasée. Les projets multiples, imbriqués ou ambigus nécessitent une configuration revue manuellement.

```yaml
process:
  install: npm ci
  build: npm run build
  run: npm run dev
```

Install et build sont des ajouts manuels facultatifs. Sans commande d'installation explicite, un `run <script>` de gestionnaire de paquets essaie Aube embarqué, puis l'installation native en cas d'échec. Les commandes sont des listes d'arguments, pas des expressions shell : ni pipe, redirection ou `&&`.

Le serveur contrôle `HOST`, `HOSTNAME` et `PORT`. Les scripts dev connus de Vite, Next, Astro et Nuxt reçoivent les options d'écoute au lancement. Un serveur personnalisé doit utiliser ces variables ou des arguments explicites. Seule la commande Run accepte `${PORT}`, comme argument entier. L'URL doit répondre avant que le déploiement soit prêt.

Créez le serveur avec le runtime et le gestionnaire de paquets sur votre `PATH`. Le code local s'exécute avec vos permissions, pas dans une sandbox. Ne déployez que du code de confiance.
