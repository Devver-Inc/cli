<script>
  import CodeBlock from '../../molecules/code-block.svelte';
</script>

## Run locally

Create and attach a supervised server once. Use a fresh name after upgrading, because older servers keep their pinned binaries.

On Linux this requires systemd and a working user session. `systemctl --user status` must be able to connect to the user bus. Containers and headless sessions often lack it. macOS uses launchd.

<h3 id="local-example">Example</h3>

```sh
devver new server app-demo
```

For an existing Git checkout with a committed root `index.html`, change to its root. Or create this small site first. Git needs your author name and email configured.

```sh
mkdir devver-demo
cd devver-demo
git init
printf '<h1>Hello from Devver</h1>\n' > index.html
git add index.html
git commit -m "Create demo site"
```

Initialize, review and commit the deployment recipe before deploying:

```sh
devver init
git add .devver.yaml
git commit -m "Configure local deployment"
devver deploy --verbose --open
devver server status
devver tui
```

For this site, `init` writes `static: { directory: . }`. Deploy reads committed HEAD, including `.devver.yaml`, not working-tree edits. `--verbose` shows progress; `--open` opens the ready local URL. You can also open the printed URL yourself. Local URLs are loopback-only, not shareable with teammates on other machines.

### Foreground server without systemd

The npm package also installs `devver-server`. Leave this process running in one terminal:

```sh
devver-server app-demo-foreground 4310
```

In another terminal using the same installation, attach and then continue with init, commit and deploy above:

```sh
devver attach http://127.0.0.1:4310/api/v1
devver server status
```

Use an unused port if 4310 is occupied. Standalone archives provide `./servers/<version>/devver-server`. Ctrl-C stops a foreground server; restart the same binary with the same name and port to reuse its stored deployments. `devver detach` only clears the target selection.

### Process apps

For a recognized single-root process project, `init` proposes a run command, such as `npm run dev`, and asks for confirmation. Existing valid config is preserved; invalid config is not overwritten. Nested, multiple or ambiguous projects need a manually reviewed recipe.

```yaml
process:
  install: npm ci
  build: npm run build
  run: npm run dev
```

Install and build are optional manual additions. Without an explicit install command, a package-manager `run <script>` first tries bundled Aube, then falls back to the project's package manager. Commands are plain argument lists, not shell expressions: no pipes, redirects or `&&`.

The server owns `HOST`, `HOSTNAME` and `PORT`. Known Vite, Next, Astro and Nuxt dev scripts receive launch-only binding flags. Custom servers must use the environment or explicit binding arguments. Only Run may use `${PORT}`, as a whole argument. The URL must answer before deployment becomes ready.

Create the server with the runtime and package manager on your `PATH`. Local code runs with your user permissions, not in a sandbox. Only deploy code you trust.
