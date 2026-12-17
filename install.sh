#!/bin/bash
# Builds bjir into ~/Applications and registers its bjir:// link.
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
APP="$HOME/Applications/bjir.app"
export PATH="/opt/homebrew/opt/rustup/bin:$PATH"

cd "$DIR"
npm install --silent
npx tauri build

pkill -x bjir || true
while pgrep -x bjir >/dev/null; do sleep 0.2; done # let it quit before replacing it
rm -rf "$APP"
mkdir -p "$HOME/Applications"
cp -R "src-tauri/target/release/bundle/macos/bjir.app" "$APP"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$APP"

# Link the Finicky rule, unless there's already a Finicky config of your own.
if [ ! -e "$HOME/.finicky.js" ] && [ ! -e "$HOME/.finicky.ts" ]; then
  ln -s "$DIR/finicky/finicky.js" "$HOME/.finicky.js"
  echo "Linked ~/.finicky.js"
elif [ "$(readlink "$HOME/.finicky.js" 2>/dev/null)" != "$DIR/finicky/finicky.js" ]; then
  echo "You already have a Finicky config: merge finicky/finicky.js into it by hand."
fi

echo "Installed: $APP"
open "$APP"
