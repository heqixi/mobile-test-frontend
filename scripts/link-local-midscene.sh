#!/usr/bin/env bash
# Link Midscene packages from mobile-test-backend/vendor into this frontend.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VENDOR="$(cd "$ROOT/../mobile-test-backend/vendor/midscene" && pwd)"
NM="$ROOT/node_modules/@midscene"

if [[ ! -d "$VENDOR/playground/dist" ]]; then
  echo "Vendored playground missing at $VENDOR/playground/dist" >&2
  echo "Run: cd ../mobile-test-backend && npm run sync:midscene" >&2
  exit 1
fi
if [[ ! -d "$VENDOR/visualizer/dist" ]]; then
  echo "Vendored visualizer missing at $VENDOR/visualizer/dist" >&2
  echo "Run: cd ../mobile-test-backend && npm run sync:midscene" >&2
  exit 1
fi

mkdir -p "$NM"
for pkg in shared core playground visualizer web; do
  src="$VENDOR/$pkg"
  dst="$NM/$pkg"
  if [[ ! -d "$src" ]]; then
    echo "skip missing $src"
    continue
  fi
  rm -rf "$dst"
  ln -s "$src" "$dst"
  echo "linked @midscene/$pkg -> $src"
done

echo "Done. Restart frontend (rsbuild) to pick up vendored Midscene UI."
