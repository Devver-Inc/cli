<div align="center">

# Devver

**The fast lane from code to feedback.**

[Get started](#get-started) · [Cloud or local](#cloud-or-local) · [Install](#install) · [Contribute](#contribute)

[![CI](https://img.shields.io/github/actions/workflow/status/Devver-Inc/cli/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/Devver-Inc/cli/actions/workflows/ci.yml) [![npm package](https://img.shields.io/badge/npm-package-cb3837?style=flat-square&logo=npm&logoColor=white)](https://www.npmjs.com/package/@devver-inc/cli) [![GitHub Releases](https://img.shields.io/badge/GitHub-Releases-5e81ac?style=flat-square&logo=github&logoColor=white)](https://github.com/Devver-Inc/cli/releases)

![Devver workflow: deploy to test locally or in the cloud, share, get feedback, and move to the next feature](docs/assets/devver-banner.svg)

</div>

Devver is a test deployment service for the space between writing code and shipping a feature. Deploy a revision in the cloud to share with your team, or run it locally to test on your own machine. Get a URL, collect feedback through the tools your team already uses, iterate with people and agents, then move on to the next feature.

Cloud and local are explicit choices. A local URL stays on your machine; use the cloud when teammates need to open the deployment.

## Get started

Install the CLI to deploy your code and connect services in an app:

```sh
npm install -g @devver-inc/cli@nightly
devver --version
```

Apps and linked services currently require the `nightly` channel from `develop`; the stable npm package does not include them yet. See the [documentation site](packages/docs/README.md) for the guides and local preview instructions.

### Test locally

You need Git and a supported platform: macOS Apple Silicon or Linux x64. On Linux, `new server` also needs systemd and a working user session; `systemctl --user status` should be able to connect to the user bus. Containers and headless sessions often lack it. Use the [foreground fallback](#without-a-systemd-user-session) below in that case.

For a Git checkout containing a committed static site, such as an `index.html` at its root:

```sh
devver new server app-demo
cd /path/to/your/site
devver init
git add .devver.yaml
git commit -m "Configure local deployment"
devver deploy --verbose --open
devver server status
devver tui
```

`new server` creates and attaches a supervised server once. Use a **fresh name** after upgrading: existing servers keep their pinned binaries, and the CLI requires an exactly matching server version. Updating the CLI does not upgrade those servers.

`init` writes `.devver.yaml`; review and commit it before deploying. Deployment reads the committed revision, not uncommitted config or source edits. For recognized single-root process projects, `init` asks you to review a run command instead; their runtimes and package managers must be on your `PATH` when you create the server. Nested or multiple projects need a manually reviewed recipe. Local code runs with your permissions, not in a sandbox.

Use `devver tui` to browse deployments. Bare `devver` shows help. The server stays attached for future commands; `devver detach` clears that selection without stopping the server.

### Without a systemd user session

The npm install also provides `devver-server`. Keep this foreground process running in one terminal:

```sh
devver-server app-demo-foreground 4310
```

In a second terminal, attach to its control API, then continue with `cd`, `init`, commit and deploy above:

```sh
devver attach http://127.0.0.1:4310/api/v1
devver server status
```

Choose an unused port if 4310 is occupied. Use the server from the same npm installation as the CLI. Standalone archives include it at `servers/<version>/devver-server`. Ctrl-C stops the foreground server; restart with the same name to reuse its stored deployments. This fallback needs no systemd session or cloud account.

### Apps and services

An app groups services that belong together, such as a frontend and its backend, across one or several repositories. Give each recipe the same `app` name and a distinct `service` name. Deploy each service separately, producer first, and use bindings to pass its URL to a consumer. A deployment is one version of one service, not the whole app. See the [service composition guide](docs/service-composition.md) for configuration and examples.

### Share through the cloud

From a Git checkout with a Devver cloud project:

```sh
devver cloud
devver auth login
devver project list        # select your project
devver deploy              # prints the deployment URL
```

Send the cloud URL to teammates or use it in your agent-assisted review workflow. Cloud deployment needs an account, project, and an existing, reviewed `.devver.yaml`. `devver init` does not generate cloud configuration. Service composition is local-only; `--open` currently works only for local deployments.

Set `DEVVER_AUTH_ENDPOINT` to override the Logto base URL for authentication. An unset or empty value uses `https://auth.devver.app/`. This does not change the cloud API URL or Logto application ID; the authentication service must accept the CLI's application ID and `http://localhost:9999/callback` redirect URI.

## Cloud or local

|  | Local | Cloud |
| :-- | :-- | :-- |
| **Best for** | Testing committed static sites, process apps and composed services on your machine | Sharing a test deployment with your team |
| **Setup** | `devver new server <name>`; no account | `devver cloud` and `devver auth login` |
| **URL** | Loopback; not publicly shareable | Share the URL printed by `devver deploy` |

Every deployment gives you a concrete revision to test and discuss. In the terminal UI, you can navigate local deployment history and explicitly merge two ready versions without changing your checkout. Local servers can also compose several services into one app across repositories; see [Service composition](docs/service-composition.md). Devver does **not** collect feedback for you; share the cloud URL in the conversations and tools where your team already works.

> [!IMPORTANT]
> Local deployments run with **your user account's permissions**. Only deploy code you trust; local servers are not a sandbox. Their API and proxy bind to loopback.

See [AGENTS.md](AGENTS.md) for the CLI/server architecture, [packages/README.md](packages/README.md) for package boundaries, and [GitHub issues](https://github.com/Devver-Inc/cli/issues) for work in progress.

## Install

| Channel | Command | What you get |
| :-- | :-- | :-- |
| Stable | `npm install -g @devver-inc/cli` | Latest stable release; does not include apps and linked services yet |
| Nightly | `npm install -g @devver-inc/cli@nightly` | Builds from `develop`, including apps and linked services |
| Preview | `npm install -g @devver-inc/cli@dev` | Opt-in development build |

To use stable and nightly side by side, install them under separate prefixes so their `devver` commands do not overwrite each other:

```sh
npm install --prefix "$HOME/.local/devver-latest" @devver-inc/cli@latest
npm install --prefix "$HOME/.local/devver-nightly" @devver-inc/cli@nightly

"$HOME/.local/devver-latest/node_modules/.bin/devver" --version
"$HOME/.local/devver-nightly/node_modules/.bin/devver" --version
```

Optional zsh aliases for `~/.zshrc`:

```sh
alias dvr='"$HOME/.local/devver-latest/node_modules/.bin/devver"'
alias dvrn='"$HOME/.local/devver-nightly/node_modules/.bin/devver"'
```

Run the corresponding `npm install --prefix ...` command again to update either channel. These installs do not support `devver update`.

The npm package installs the native executable for your platform. **Node is needed to install it, not to run `devver` or its packaged server; Bun is not needed at runtime either.** Supported native packages are macOS Apple Silicon (macOS 14+) and Linux x64. Windows releases are paused pending runtime verification. Local static serving bundles its tools, so server startup does not download them.

Standalone binaries are available from [GitHub Releases](https://github.com/Devver-Inc/cli/releases). Keep each CLI with its matching versioned server. To update a supported global npm install, run `devver update`; Homebrew stable installs use `brew update && brew upgrade devver-cli`. Source builds and standalone downloads do not self-update. Existing supervised local servers retain their pinned binaries after a CLI update.

### Shell completions

Homebrew installs Bash, Zsh and Fish completions with the stable CLI. Your shell must load Homebrew's completion directory; see [Homebrew's shell completion setup](https://docs.brew.sh/Shell-Completion) if completions do not appear after restarting the shell.

For npm or standalone installs, let Devver set up your shell. The command detects `$SHELL`, previews the files and exact startup lines it will add, and asks before writing:

```sh
devver completions install
devver completions install --shell zsh --dry-run
```

Use `--shell bash`, `--shell zsh` or `--shell fish` to override detection. `--yes` applies the preview without prompting for automation; without it, non-interactive runs make no changes. Repeating the command updates the script without duplicating startup lines. Open a new shell afterwards, and rerun after upgrading Devver.

Zsh uses `${ZDOTDIR:-$HOME}/.zshrc`, initializes completion only if needed, and sources the script from `${XDG_DATA_HOME:-$HOME/.local/share}/devver/completions/`. Bash sources its script from the same directory through `.bashrc` and the first existing login profile (`.bash_profile`, `.bash_login`, `.profile`, or a new `.bash_profile`). Fish loads `${XDG_CONFIG_HOME:-$HOME/.config}/fish/completions/devver.fish` automatically and needs no startup-file edit. npm install never edits shell config.

To manage the files yourself, `--completions` still prints to stdout. These commands never contact a server:

```sh
# Bash: requires bash-completion to be configured to load this directory
mkdir -p ~/.local/share/bash-completion/completions
devver --completions bash > ~/.local/share/bash-completion/completions/devver

# Zsh: add ~/.zsh/completions to fpath before compinit in ~/.zshrc
mkdir -p ~/.zsh/completions
devver --completions zsh > ~/.zsh/completions/_devver

# Fish: automatically loads files in this directory
mkdir -p ~/.config/fish/completions
devver --completions fish > ~/.config/fish/completions/devver.fish
```

Restart your shell after setup. Regenerate the file after upgrading Devver to pick up new commands. `--completions sh` is an alias for Bash. Bash, Zsh and Fish suggest saved local server names for `server stop/remove` and ready local deployment IDs for `merge`. Deployment suggestions are cached when the TUI loads or `server status` lists deployments; Tab never contacts a server or cloud API. Regenerate installed completion scripts after upgrading. PowerShell completions are not supported.

## Contribute

Development uses [Bun](https://bun.sh) and Node for tooling. From the repository root:

```sh
bun install
bun run dev          # run the CLI from source, with restarts
bun run check        # format, lint, and type-check
bun test             # full test suite
```

`bun run build` produces standalone CLI and server executables. For a disposable local-server test, use `mise run dev-local`. Every PR needs a Changeset: `mise run bump` for a release change, or `mise run no-release` for a change without a bump. The root package version is the committed baseline; pending Changesets on `develop` determine the next planned version.

### Authentication environments

The CLI uses production Logto by default. Set `DEVVER_LOGTO_ENDPOINT=https://auth.dev.devver.app` to use the registered dev CLI application. `DEVVER_LOGTO_APP_ID` overrides the app ID and is required for other endpoints. The application must allow `http://localhost:9999/callback`. Sessions and selected organizations are isolated by endpoint and app ID; the default production session keeps its existing location.

For the hosted tunnel development environment, use `https://auth.dev.devver.app` and its registered interactive CLI app ID. `DEVVER_SHARE_API` selects the share API origin and defaults to `https://share.dev.devver.app`; its Logto resource is that origin plus `/api`. A custom Logto endpoint or an explicit `DEVVER_SHARE_API` enables requesting that resource during login. Default production login keeps its existing resource list. These origins must use HTTPS and cannot include credentials, paths, queries, or fragments. Changing the share API does not change the selected local or cloud deployment target.

`develop` carries nightly builds; `main` carries stable releases. A maintainer runs the **Release** workflow on `main` with an empty tag field to version, test, tag, and publish a new stable release. To resume a failed publish after tagging, rerun it with the existing `v*` tag. Merge its release commit back into `develop` before the next nightly. See [the release workflow](.github/workflows/release.yml) for the exact steps and [AGENTS.md](AGENTS.md) for project conventions.

Found a bug or have an idea? [Open an issue](https://github.com/Devver-Inc/cli/issues).
