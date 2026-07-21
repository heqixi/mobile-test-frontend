#!/usr/bin/env bash
# Link local midscene packages into mobile-test-frontend node_modules.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MS="$(cd "$ROOT/../midscene" && pwd)"
NM="$ROOT/node_modules/@midscene"

if [[ ! -d "$MS/packages/visualizer/dist/es" ]]; then
  echo "Local visualizer dist missing at $MS/packages/visualizer/dist" >&2
  exit 1
fi
if [[ ! -d "$MS/packages/playground/dist" ]]; then
  echo "Local playground dist missing — run backend scripts/link-local-midscene.sh first" >&2
  exit 1
fi

mkdir -p "$NM"
for pkg in shared core playground visualizer; do
  src="$MS/packages/$pkg"
  dst="$NM/$pkg"
  if [[ ! -d "$src" ]]; then
    echo "skip missing $src"
    continue
  fi
  rm -rf "$dst"
  ln -s "$src" "$dst"
  echo "linked @midscene/$pkg -> $src"
done

echo "Done. Restart frontend (rsbuild) to pick up local Midscene UI."
