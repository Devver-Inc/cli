<script>
  import CodeBlock from '../../molecules/code-block.svelte';
</script>

## Secrets

Le serveur local prend en charge des secrets runtime via une configuration fnox chiffrée avec age et commitée. Les commandes `devver secret set/list/delete` restent non prises en charge et échouent.

<h3 id="secrets-example">Exemple</h3>

```yaml
process:
  run: node server.mjs
  secrets:
    provider: fnox
    config: fnox.toml
```

La configuration fnox doit utiliser uniquement des providers age et des valeurs chiffrées. Installez l'identité age hors du dépôt dans `<instance-directory>/fnox/age.txt` sous l'utilisateur du serveur. Sous macOS et Linux, l'instance se trouve dans `${XDG_DATA_HOME:-$HOME/.local/share}/devver/servers/<server-name>`, selon l'environnement du serveur.

Le répertoire `fnox` doit appartenir à cet utilisateur avec le mode 0700 ; l'identité doit être un fichier ordinaire, sans lien symbolique, en mode 0600. Aucune commande CLI ne l'installe ou ne la renouvelle. Ne commitez jamais d'identité privée ou de secret en clair.

Les secrets atteignent seulement le processus Run, pas Install ou Build. L'injection runtime est actuellement disponible sous macOS et Linux. Suivez la [référence de configuration fnox](https://github.com/Devver-Inc/cli/blob/develop/docs/service-composition.md#secrets-with-fnox) avant d'utiliser cette recette.
