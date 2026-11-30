<script>
  import CodeBlock from '../../molecules/code-block.svelte';
</script>

# Installation

Install the CLI to deploy your code and connect services in an app.

<h3 id="installation-example">Example</h3>

```sh
npm install -g @devver-inc/cli@nightly
devver --version
```

Apps and linked services currently require the `nightly` channel from `develop`; the stable npm package does not include them yet. Check current tags with `npm view @devver-inc/cli dist-tags`.

### Requirements

Native packages support macOS Apple Silicon and Linux x64. Windows releases are paused. Git is required for deployment. Node/npm are needed to install the package, not to run the native CLI or its packaged server. Process apps still need their own runtime and package manager.

Standalone archives are available from [GitHub Releases](https://github.com/Devver-Inc/cli/releases). Choose a nightly for apps and linked services, and keep the archive layout intact, including `servers/<version>/devver-server`.

### Updating and version checks

Global npm stable/nightly installs use `devver --update`. To switch stable to nightly, use the nightly install above. Standalone and source builds do not self-update. Homebrew stable uses `brew update && brew upgrade devver-cli`.

CLI and server versions must match exactly. Existing supervised servers retain their pinned binaries and environment after CLI upgrades. Use a fresh server name for a new build.

If `devver --version` remains old, check `command -v devver`, `npm prefix -g` and `npm ls -g --depth=0`. A separately installed global `@devver-inc/cli-darwin-arm64` or `@devver-inc/cli-linux-x64` can shadow the CLI's nested dependency. If that stale package is a direct global install, uninstall it using the same npm prefix, reinstall the nightly and check the version again.

Bare `devver` shows help. Use `devver tui` to browse deployments.
