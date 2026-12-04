#!/usr/bin/env bash
set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
cd "$DEVVER_DEMO_ROOT"
bun run build
mkdir -p "$DEVVER_DEMO"
for service in backend frontend; do
  directory="$DEVVER_DEMO/$service"
  if [[ -d "$directory/.git" ]] && git -C "$directory" rev-parse --verify HEAD >/dev/null 2>&1; then
    continue
  fi
  mkdir -p "$directory"
  cp -R "examples/service-composition/$service/." "$directory/"
  git -C "$directory" init -q -b main
  git -C "$directory" config user.name "Devver Demo"
  git -C "$directory" config user.email "demo@devver.invalid"
  git -C "$directory" add .
  git -C "$directory" commit -qm "Add $service demo"
done
version=$(bun -p 'require("./package.json").version')
exec "$DEVVER_DEMO_ROOT/servers/$version/devver-server" demo "${PORT:?Amp must supply PORT}"
