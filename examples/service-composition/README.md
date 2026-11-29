# Try service composition in an orb

From the Devver repository root, start the saved services:

```sh
amp orb services ensure
```

This builds the current CLI/server, seeds two independent Git repositories, starts an isolated local server, deploys the backend before the frontend, and prints an authenticated preview link. Node 24 or newer, Bun, Git, curl, jq and the Amp CLI must be installed. The declared services run on Linux orbs. Node runs the TypeScript examples directly without a build or dependencies.

Open the printed **Devver service composition** portal. The page calls a Node frontend which calls the backend using the URL injected by `.devver.yaml`. The preview bridge preserves the deployment hostname while making it accessible through an orb portal. Node's backend request uses loopback with the bound Host header because Node does not resolve wildcard `.localhost` names in the orb.

## Use the terminal

Run these commands from the Devver repository root:

```sh
source scripts/demo/env.sh
cd "$DEVVER_DEMO/frontend"
cat .devver.yaml
devver server status
devver deploy --verbose
```

The demo environment changes only this shell. Open a new shell to leave it. `devver tui` opens the local deployment browser. Demo repositories and CLI config live in `.amp/in/orb-backup/service-demo/`. Server data lives outside the source checkout at `~/.local/share/devver-service-demo/`; this avoids Pitchfork's Git checkout routing guard. Ports 31854 and 31855 are reserved by `.amp/services.yaml` for the demo control server and preview.

## Change the backend

```sh
cd "$DEVVER_DEMO/backend"
sed -i 's/backend-v1/backend-v2/' server.ts
git add server.ts
git commit -m 'Change backend response to v2'
devver deploy --verbose
cd "$DEVVER_DEMO/frontend"
devver deploy --verbose
devver server status
amp orb service restart devver-demo
```

Reload the portal to see backend v2. The preview selects the newest ready frontend when it starts. Earlier frontend deployments retain their exact backend pins; they are not retargeted.

## Run it again

`amp orb services ensure` is safe to repeat. It does not create extra deployments when ready services exist. A service restart preserves your generated repositories, uncommitted edits, deployment history and configuration. It never copies examples over an initialized demo repository. To use updated example files, edit and commit the generated repository explicitly.

After editing Devver itself, restart the demo services:

```sh
amp orb service restart devver-demo-server
amp orb service restart devver-demo
```

The server restart rebuilds the CLI/server before restoring its existing deployments. If startup fails, inspect `amp orb service logs devver-demo-server` and `amp orb service logs devver-demo`. No personal Devver target or config is changed. Local workload code still runs with your user's permissions.

To stop the demo without deleting anything:

```sh
amp orb service stop devver-demo
amp orb service stop devver-demo-server
```

Fresh orbs seed fresh demo repositories from these committed examples. Generated portal URLs and deployment IDs are never saved in source control. To make this available to future orbs, these files must be present on the branch the orb checks out.
