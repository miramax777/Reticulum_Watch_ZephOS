#!/usr/bin/env bash
# Builds the watch app in SRC (a checkout of some commit) and copies the resulting .zab to OUT.
#
#     bash tools/ci/build-channel.sh SRC OUT
#
# Steps: npm ci, npm test, zeus build (headless: no login is needed for `zeus build`, only for
# `zeus preview`). Used by .github/workflows/build-and-publish.yml; it also works locally on a
# clean checkout. Note: `zeus build` itself empties SRC/dist first; the new .zab is the one copied.
set -euo pipefail

src=${1:?usage: build-channel.sh SRC OUT}
out=${2:?usage: build-channel.sh SRC OUT}
mkdir -p "$out"
out=$(cd "$out" && pwd)

cd "$src"
marker=$(mktemp)
npm ci --no-audit --no-fund
npm test
npm run build --silent </dev/null
zab=$(find dist -maxdepth 1 -name '*.zab' -newer "$marker" -print | head -n 1)
rm -f "$marker"
if [ -z "$zab" ]; then
  echo "build-channel: zeus build wrote no new .zab into $src/dist" >&2
  exit 1
fi
cp "$zab" "$out/"
echo "build-channel: $(basename "$zab") -> $out"
