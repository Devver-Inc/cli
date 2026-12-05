#!/usr/bin/env bash

DEVVER_DEMO_ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
export DEVVER_DEMO_ROOT
export DEVVER_DEMO="$DEVVER_DEMO_ROOT/.amp/in/orb-backup/service-demo"
export PATH="$DEVVER_DEMO_ROOT:$PATH"
export XDG_DATA_HOME="$HOME/.local/share/devver-service-demo"
export XDG_CONFIG_HOME="$DEVVER_DEMO/config"
export XDG_CACHE_HOME="$DEVVER_DEMO/cache"
export XDG_STATE_HOME="$DEVVER_DEMO/state"
