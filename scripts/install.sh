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

if ! command -v brew >/dev/null 2>&1; then
  echo "Homebrew is required to install Übersicht." >&2
  exit 1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is required to run the gold price fetcher." >&2
  exit 1
fi

if ! brew list --cask ubersicht >/dev/null 2>&1; then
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

if ! open -b tracesOf.Uebersicht >/dev/null 2>&1; then
  if ! open -a "Übersicht" >/dev/null 2>&1; then
    open -a "Ubersicht" >/dev/null 2>&1 || true
  fi
fi

echo "Installed gold-show widget:"
echo "  $WIDGET_LINK -> $WIDGET_SRC"
echo
echo "If the card is not visible, open Übersicht from the menu bar and choose Refresh All Widgets."
