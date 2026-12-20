#!/bin/bash
# Builds the Vite web game and copies the offline bundle into the iOS app target.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DEST="${SRCROOT:-$ROOT/ios}/NeonBreaker/www"

export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:${PATH:-}"

if ! command -v npm >/dev/null 2>&1; then
  echo "error: npm is required to bundle NEON BREAKER into the iOS app." >&2
  echo "Install Node.js 22+, then rebuild. See README.md." >&2
  exit 1
fi

cd "$ROOT"

if [ ! -d node_modules ]; then
  npm ci
fi

npm run build

rm -rf "$DEST"
mkdir -p "$DEST"
cp -R "$ROOT/dist/." "$DEST/"

if [ ! -f "$DEST/index.html" ]; then
  echo "error: web bundle missing index.html after copy." >&2
  exit 1
fi

echo "Bundled NEON BREAKER web assets into $DEST"
