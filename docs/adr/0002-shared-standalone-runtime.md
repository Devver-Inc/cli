# One runtime per platform package

Share the CLI's compiled Bun runtime with the foreground server. The failed nightly upload contained a 212.7 MB compressed macOS platform package, which npm rejected with `413 Payload Too Large`. Splitting packages by platform no longer leaves enough room for two runtimes and the offline toolchain.

## Sharing the runtime removes 80.9 MB from the Linux download

Measurements use Bun 1.5.0 on Linux x64, the same dependencies and packaged tools, and `npm pack` with the same file layout. Sizes are decimal MB. The split baseline uses the previous build settings: unminified CLI and syntax-minified server. The minified alternative enables all minification options and preserves names.

| Packaging | npm download | Unpacked package | Server executable per pin |
| --- | --: | --: | --: |
| Separate CLI and server | 246.0 MB | 526.3 MB | 163.0 MB |
| Separate, fully minified | 245.6 MB | 523.2 MB | 162.1 MB |
| Shared runtime | 165.1 MB | 364.6 MB | 181.0 MB |

Minification saves only 0.3 MB of compressed transfer and does not solve the upload failure. Sharing saves 80.9 MB, or 32.9%, without changing packaged tool versions or downloading anything at startup. The macOS release build must also pass the size budget before publication; these measurements describe Linux, not an estimate for macOS.

Reproduce the shared package measurement with `bun run scripts/build-npm-fixture.ts`, then `DEVVER_ALLOW_NPM_FIXTURE=1 npm pack --workspace @devver-inc/cli-linux-x64 --json`. The fixture contains only host binaries and must never be published.

## Independent pins cost more per instance

Each new instance still receives its own owner-only executable copy. The combined binary adds 18.0 MB to each new pin. Existing pins retain their original binary and size. Pitchfork, Ferron, Aube and their licenses contribute the same 93.3 MB per pin in both layouts.

These totals add measured file sizes for one installed package and independent pins, without filesystem compression or deduplication. Downloads happen once per package installation; creating an instance copies files locally.

| New instances | Previous layout on disk | Shared layout on disk |
| ------------- | ----------------------: | --------------------: |
| None          |                526.3 MB |              364.6 MB |
| One           |                782.7 MB |              638.9 MB |
| Five          |               1808.0 MB |             1736.1 MB |
| Ten           |               3089.6 MB |             3107.6 MB |

Accept the larger per-instance copy to preserve independent immutable pins and fit npm's upload budget. At ten new instances, total logical disk use exceeds the previous layout even though installation and transfer remain smaller.

## Preserve the executable paths and process boundary

`devver` remains a native executable. The standalone dispatcher imports only the selected CLI or server entrypoint. `servers/<version>/devver-server` becomes a small shell launcher that selects server mode in the packaged executable. Homebrew and npm retain their existing relative paths.

Pinning copies the native combined executable as `devver-server`, whose basename selects server mode. Pinned instances do not depend on the launcher or original installation. Existing standalone server binaries continue to run unchanged. The server remains a separate foreground process with its own Effect scope.

Archive hard links are unsuitable: `npm pack` records them, but npm installation omits their linked paths. The launcher therefore remains an ordinary executable file. Assembly verifies its exact content and rejects compressed standalone archives above 180 MB; packed-artifact tests independently enforce the same npm package budget and run with neither Node nor Bun on the runtime PATH.
