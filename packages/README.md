# Deep modules

Use this layout for workspace packages with a source API:

```text
packages/<name>/
  package.json      # exports maps the root and deliberate subpaths
  index.ts          # curated, side-effect-free API
  src/              # private implementation
```

Automated tests and private fixtures live in the repository-root `tests/` directory, outside `packages/`.

Keep one lightweight `index.ts` per package. Export specific names or focused namespaces, not entire implementation folders. Use subpaths for runnable entry points, heavy dependencies, and platform-specific features that must stay out of the root import graph.

The server root exposes config, identity, tracing, Windows ACL helpers, the deployment store, and the resource engine. Opening a store or journal loads the SQLite driver on demand. `@devver/server/main` owns startup and deployment hosting. The CLI root exposes shared helpers and renderer-free graph logic; `@devver-inc/cli/tui` and `@devver-inc/cli/windows-supervision` keep the renderer and Windows supervisor separate. These source entry points are for the workspace; the published CLI package distributes executable launchers, not a JavaScript SDK.

Run `bun run lint:boundaries` (also part of `bun run check`). It scans imports with Bun's TypeScript parser and fails if no package sources are found; dependency-cruiser cannot scan this workspace with TypeScript 7. The enforced rules are:

1. Only the files declared in a package's `exports` map are public entry points. A root-level file is not automatically public.
2. Files within their own package use direct imports. Cross-package callers use the exported package name or subpath.
3. Tests import exported entry points, not private internals. The checker also enforces this for relative paths.
4. Imports must not form dependency cycles.
5. CLI core imports only core; CLI infrastructure may import core and infrastructure but not CLI presentation or the TUI. CLI commands compose both. The TUI may import core and infrastructure, but never CLI command wiring.
