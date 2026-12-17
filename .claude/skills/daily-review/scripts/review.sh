#!/bin/sh
# Helper for the bjir daily review skill.
#   check    exits 1 unless the current directory is inside the bjir project
#   changed  lists project files changed since the last review
#   done     marks now as the last review
set -u
ROOT="$HOME/claude-apps/bjir"
SKILL="$ROOT/.claude/skills/daily-review"
STAMP="$SKILL/last-review"

check() {
  if [ ! -f "$ROOT/src-tauri/tauri.conf.json" ] \
    || ! grep -q '"identifier": "local.bjir"' "$ROOT/src-tauri/tauri.conf.json"; then
    echo "bjir daily review: the bjir project isn't at $ROOT, so this review can't run." >&2
    exit 1
  fi
  root=$(cd "$ROOT" && pwd -P)
  here=$(pwd -P)
  case "$here/" in
    "$root/"*) echo "ok: $here is inside bjir" ;;
    *)
      echo "bjir daily review: only runs inside the bjir project ($root). Current folder: $here" >&2
      exit 1
      ;;
  esac
}

case "${1:-}" in
  check) check ;;
  changed)
    check >/dev/null || exit 1
    if [ -f "$STAMP" ]; then
      echo "Last review: $(date -r "$STAMP" '+%Y-%m-%d %H:%M')"
      newer="-newer $STAMP"
    else
      echo "Last review: none recorded, listing every file"
      newer=""
    fi
    cd "$ROOT" && find src src-tauri/src src-tauri/Cargo.toml src-tauri/tauri.conf.json \
      src-tauri/capabilities index.html package.json vite.config.js install.sh \
      -type f $newer 2>/dev/null | sort
    ;;
  done)
    check >/dev/null || exit 1
    touch "$STAMP" && echo "Review marked done at $(date '+%Y-%m-%d %H:%M')"
    ;;
  *)
    echo "usage: review.sh check|changed|done" >&2
    exit 2
    ;;
esac
