#!/usr/bin/env bash
set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
control=http://127.0.0.1:31854/api/v1
deadline=$((SECONDS + 90))
until curl -fsS "$control/identity" >/dev/null 2>&1; do
  if (( SECONDS >= deadline )); then
    printf 'Demo server did not become ready; inspect amp orb service logs devver-demo-server\n' >&2
    exit 1
  fi
  sleep 0.25
done
devver attach "$control"
ready_url() {
  curl -fsS "$control/deployments" | jq -er --arg service "$1" '
    [.[] | select(.status == "ready" and .appName == "poopeedoo" and .serviceName == $service)]
    | sort_by(.createdAt, .deploymentId) | last | .url // empty'
}
for service in backend frontend; do
  if ! ready_url "$service" >/dev/null; then
    (cd "$DEVVER_DEMO/$service" && devver deploy --verbose)
  fi
done
DEVVER_URL=$(ready_url frontend)
export DEVVER_URL
exec node "$DEVVER_DEMO_ROOT/scripts/demo/preview.ts"
