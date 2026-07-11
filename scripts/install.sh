#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WIDGET_SRC="$ROOT_DIR/gold-show.widget"
WIDGETS_DIR="${UBERSICHT_WIDGETS_DIR:-$HOME/Library/Application Support/Übersicht/widgets}"
WIDGET_LINK="$WIDGETS_DIR/gold-show.widget"

if [[ ! -d "$WIDGET_SRC" ]]; then
  echo "Widget source not found: $WIDGET_SRC" >&2
  exit 1
fi

NODE_BIN="$(command -v node 2>/dev/null || true)"
if [[ -z "$NODE_BIN" ]]; then
  echo "Node.js is required to run the gold price fetcher." >&2
  exit 1
fi

NODE_MAJOR="$("$NODE_BIN" -p 'Number(process.versions.node.split(".")[0])' 2>/dev/null || true)"
if [[ ! "$NODE_MAJOR" =~ ^[0-9]+$ ]] || (( NODE_MAJOR < 18 )); then
  echo "Gold Show requires Node.js 18 or newer (found: $("$NODE_BIN" --version 2>/dev/null || echo unknown))." >&2
  exit 1
fi

if ! open -Ra "Übersicht" >/dev/null 2>&1 && ! open -Ra "Ubersicht" >/dev/null 2>&1; then
  if ! command -v brew >/dev/null 2>&1; then
    echo "Übersicht is not installed. Install it manually or install Homebrew and rerun this script." >&2
    exit 1
  fi
  brew install --cask ubersicht
fi

mkdir -p "$WIDGETS_DIR"

if [[ -L "$WIDGET_LINK" ]]; then
  rm "$WIDGET_LINK"
elif [[ -e "$WIDGET_LINK" ]]; then
  backup="$WIDGET_LINK.backup.$(date +%Y%m%d%H%M%S)"
  mv "$WIDGET_LINK" "$backup"
  echo "Existing widget moved to: $backup"
fi

ln -s "$WIDGET_SRC" "$WIDGET_LINK"

if [[ "${GOLD_SHOW_SKIP_OPEN:-0}" != "1" ]]; then
  if ! open -b tracesOf.Uebersicht >/dev/null 2>&1; then
    if ! open -a "Übersicht" >/dev/null 2>&1; then
      open -a "Ubersicht" >/dev/null 2>&1 || true
    fi
  fi
fi

echo "Installed gold-show widget:"
echo "  $WIDGET_LINK -> $WIDGET_SRC"
echo
echo "If the card is not visible, open Übersicht from the menu bar and choose Refresh All Widgets."
