#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

is_supported_node() {
  local candidate="$1"
  [[ -x "$candidate" ]] || return 1

  local major
  major="$("$candidate" -p 'Number(process.versions.node.split(".")[0])' 2>/dev/null)" || return 1
  [[ "$major" =~ ^[0-9]+$ ]] && (( major >= 18 ))
}

find_node() {
  local candidate

  if [[ -n "${GOLD_SHOW_NODE_BIN:-}" ]]; then
    if is_supported_node "$GOLD_SHOW_NODE_BIN"; then
      printf '%s\n' "$GOLD_SHOW_NODE_BIN"
      return 0
    fi
    printf 'GOLD_SHOW_NODE_BIN does not point to Node.js 18 or newer: %s\n' "$GOLD_SHOW_NODE_BIN" >&2
    return 1
  fi

  candidate="$(command -v node 2>/dev/null || true)"
  if [[ -n "$candidate" ]] && is_supported_node "$candidate"; then
    printf '%s\n' "$candidate"
    return 0
  fi

  for candidate in \
    "/opt/homebrew/bin/node" \
    "/usr/local/bin/node" \
    "$HOME/.homebrew/bin/node"
  do
    if is_supported_node "$candidate"; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done

  return 1
}

if ! NODE_BIN="$(find_node)"; then
  printf 'Gold Show requires Node.js 18 or newer. Run ./scripts/install.sh after installing Node.js.\n' >&2
  exit 127
fi

exec "$NODE_BIN" "$SCRIPT_DIR/fetch-price.mjs"
