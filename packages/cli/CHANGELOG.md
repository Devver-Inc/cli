# @devver-inc/cli

## 0.2.0

### Minor Changes

- ff7392c: Group local TUI deployments by app, include linked services from other repositories, and show each service's pinned dependency deployments and URLs separately from Git history.
- ff7392c: Name local deployments by their commit subject and open full details with `d`
- ff7392c: Resume interrupted config-less static local deployments after a server restart using durable Effect workflows. Deploying the same commit again still creates a separate deployment with its own URL. Deployments with committed configuration retain their existing lifecycle.
- ff7392c: Serve local static deployments with packaged Ferron 2.8.1 instead of Websitino. Each deployment now gets a Devver-reserved loopback port and its own owner-only generated config, which replaces the bumpable Pitchfork port and lifts the macOS 14 requirement for static serving.
- ff7392c: Add `devver completions install` to preview and install Bash, Zsh and Fish completions with shell detection and idempotent startup configuration.
- ff7392c: Link ordinary local deployments to the nearest ready deployment on the same checkout's first-parent Git history instead of always creating independent roots.
- ff7392c: Light the selected deployment's lineage in the terminal UI: one lane per deployment, a travelling highlight that solidifies each hop in turn, dashed and dimmed lanes for everything outside the lineage, reciprocal ①/② merge-parent echoes, and the selected row expanded in place with its parents, URL and children. `DEVVER_REDUCED_MOTION` turns the motion off.
- ff7392c: Run local process development deployments using the project's package manager, with hidden Aube dependency installation and native fallback. `devver init` asks only for the run command; optional install and build overrides remain available in `.devver.yaml`.
- ff7392c: Merge two ready local deployments into a new deployment backed by a two-parent Git commit, preserving both source apps and recording both lineage parents.
- ff7392c: Compose services into apps on local servers. `.devver.yaml` declares `app`, `service`, `depends_on` and build/runtime bindings that inject a producer deployment's URL; `devver deploy --service <name>` deploys one service of a multi-service config. Add `devver remove <deploymentId>`, `devver service list` and `devver service remove <serviceId>`. The service list includes empty services and their removal IDs. Producer selections freeze at deploy time, survive restarts and crashes, and missing dependencies fail with a named error. Process services can decrypt committed age-only fnox configurations at runtime without exposing secrets to install, build, logs or manifests.

### Patch Changes

- ff7392c: Show the destination and exact .devver.yaml contents in a terminal code block before confirming process configuration in init, and simplify its prompts and errors. Share the code-block presentation with shell completion installation.
- ff7392c: Detect JavaScript stacks independently for root and nested workspace projects during init. Only generate unambiguous static configs for selected local targets; refuse unreviewed cloud and Node commands. Cloud deploy no longer generates a config implicitly.
- ff7392c: Export CLI and local server traces to an OpenTelemetry collector when `OTEL_EXPORTER_OTLP_ENDPOINT` is set.
- ff7392c: Unify static and process creation behind one durable lifecycle and wire the resource engine into it. Static and process deployments become two implementations of one workload capability selected from the recorded specification; every creation runs on the historical workflow identity (dedup by deployment id, durable interrupt, typed terminal result), while each deployment owns a per-deployment resource journal whose desired-state graph (verified workspace, hosted workload) is applied and torn down in dependency order with an idempotent legacy fallback for pre-engine deployments. Server Git and process workloads now run through the platform child process service: interruptions await the killed process group, a cancelled create withdraws and removes its worktree only after its run body truly terminated, and a failed create's staged message reaches the CLI unchanged. Restart reconciliation adopts existing deployments by reusing their matching worktrees, preserving untracked build output and printed URLs.
- ff7392c: Allow overriding the Logto authentication endpoint with DEVVER_AUTH_ENDPOINT.
- ff7392c: Remove the repeated local deployment warning from deploy and merge output. Show a shared progress spinner while deploy, merge, remove and `new server` wait: a persistent white bracketed logo with a two-character band sweeping left to right, cyan for local targets and magenta for cloud. It runs only when output is an interactive terminal and follows Effect's terminal capability detection for color.
- ff7392c: Describe every CLI command and subcommand in help and shell completions.
- ff7392c: Freeze each local deployment's resolved specification before workload preparation so an interrupted first attempt reuses it on recovery. Adopt existing journal specifications without rereading committed configuration. Keep startup reconciliation from withdrawing a workflow deployment that has already resumed while older workloads are restored.
- ff7392c: Show command help for bare `devver` and `devver help`; open the terminal UI explicitly with `devver tui`.
- ff7392c: Document static shell completion setup for npm installs and install Bash, Zsh and Fish completions with the Homebrew formula.
- ff7392c: Suggest saved local server names and cached ready deployment IDs in Bash, Zsh, and Fish completions without network requests on Tab.
- ff7392c: Upgrade Effect and its platform and SQLite packages to 4.2.0 and OpenTUI to 0.9.12. Report SQLite journal setup failures as deployment startup errors. Serialize Pitchfork manifest writes so concurrent publishes, such as restoring deployments while an interrupted one resumes, no longer fail.
- ff7392c: Serve static site routes through the app's index page while preserving 404s for missing assets.
- ff7392c: Stop drawing deployment lanes that lead to no child

## 0.1.0

### Minor Changes

- 8e20cf9: Show supported stable and nightly updates in the terminal UI and update npm-global or Homebrew-managed installations with `devver --update`.
- 8e20cf9: Copy ready local deployment URLs with c in the TUI and show actionable guidance for unavailable, failed, and empty deployment listings.
- 8e20cf9: Render local deployments as a parent-child tree in the TUI with j/k/h/l navigation and o to open a ready deployment URL in the browser.
- 8e20cf9: Keep local static deployments independent across revisions and server restarts: two explicit deploys from one checkout serve their own committed revision at their own stable URL, and a restarted server reconciles its durable records with the processes and routes it finds, recovering healthy deployments on their published addresses and reporting the rest degraded instead of ready.
- 8e20cf9: Allow renaming local deployments from the TUI while retaining deployment IDs and persisted names across server restarts.
- 8e20cf9: Ability to have a server running locally
- 8e20cf9: Deploy one committed static root to an attached local server: `devver deploy` selects the checkout's exact committed HEAD, the server synchronizes it into an instance-owned bare repository, serves a detached worktree through one per-instance Pitchfork supervisor and its loopback proxy, and prints a native `<id>.<instance>.localhost` app URL only after it answers. Pitchfork assigns and bumps each daemon's port. A newly created server pins the build that created it under its instance ID, without replacing binaries used by existing instances.
- 8e20cf9: Ship native self-contained CLI and server executables in the npm package for macOS arm64 and Linux x64. Installation needs Node, but running either command needs neither Node nor Bun.
- 8e20cf9: Attach `devver new server` to the instance it creates and print the ready URL, so no manual attach step follows creation.
- 8e20cf9: Rename the npm package from `@devver/cli` to `@devver-inc/cli`. Install with `npm install -g @devver-inc/cli`. The GitHub org owns this scope, and publishing moves to npm trusted publishing.
- 8e20cf9: Move the terminal UI into the CLI package, connect organization and project selection to the authenticated CLI, remove fabricated deployment previews, and update OpenTUI to 0.6.8.
- 8e20cf9: Add `devver server stop` to halt a supervised instance while preserving its state, and `devver server remove` to stop and delete an instance after an explicit confirmation.

### Patch Changes

- 8e20cf9: Explain that creating a supervised server needs a packaged build, and print expected server-creation failures without stack traces.
- 8e20cf9: Explain how to fix local deploy failures outside a Git repository or before its first commit.
- 8e20cf9: Require `--yes` for non-interactive server removal and allow it to bypass the interactive confirmation.
- 8e20cf9: Show only deployments from the current Git checkout in the local TUI, while keeping the full server list for non-Git workspaces.
- 8e20cf9: Treat stopping an already-stopped server as success, so `devver server stop` and `remove` work on instances whose process already died.
- 8e20cf9: Keep ordinary local deployments as independent roots instead of inventing parent-child links from repository order.
- 8e20cf9: Show the server creation error message without printing nested error causes. Keep the packaged-build hint when creating a server from source.
- 8e20cf9: Show real local deployment statuses in the TUI, grouped by checkout when Git identifies one. Distinguish empty, unavailable, and failed listings.
- 8e20cf9: Show the selected local instance and invocation workspace in the TUI without requiring cloud authentication. Keep the TUI unselected when no target is configured.
- 8e20cf9: Recognize global npm installations with a nested platform package when checking for updates.
- 8e20cf9: Split the native executables into per-platform npm packages, `@devver-inc/cli-darwin-arm64` and `@devver-inc/cli-linux-x64`, which `@devver-inc/cli` pins as optional dependencies. A single tarball carrying both targets exceeded the npm size limit. `npm install -g @devver-inc/cli` is unchanged and now downloads only the matching platform.
- 8e20cf9: Add an opt-in `devver deploy --open` flag to open the deployed local app URL after a successful deployment.
- 8e20cf9: Package checksum-verified Pitchfork and Websitino binaries alongside the server for isolated local static serving.
- 8e20cf9: Reuse the API client across terminal UI requests while keeping organization credentials current.
- 8e20cf9: Make local deploy output concise by default, with deployment details available through --verbose. Generate a static directory config for HTML-only sites on explicit `devver init` instead of unusable Bun service commands.
