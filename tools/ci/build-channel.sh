#!/usr/bin/env bash
# Builds the watch app in SRC (a checkout of some commit) and copies the resulting .zab to OUT.
#
#     bash tools/ci/build-channel.sh SRC OUT [preview|production]
#
# Steps: npm ci, npm test, then the build:
# - preview (default): tools/ci/build-preview.cjs, the package the Zepp app's Developer Mode installs
#   from a QR code (a `zeus build` package is refused with "Only preview packages are supported");
# - production: `zeus build` (npm run build), the package for the Zepp app store and the release archive.
# Neither needs a Zepp login. The build script is taken from this script's folder, so an older SRC
# (a release tag) is built the same way. `zeus` empties SRC/dist before building.
# Used by .github/workflows/build-and-publish.yml; it also works locally on a clean checkout.
set -euo pipefail

src=${1:?usage: build-channel.sh SRC OUT [preview|production]}
out=${2:?usage: build-channel.sh SRC OUT [preview|production]}
mode=${3:-preview}
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out"
out=$(cd "$out" && pwd)

cd "$src"
marker=$(mktemp)
npm ci --no-audit --no-fund
npm test
case "$mode" in
  preview) node "$here/build-preview.cjs" </dev/null ;;
  production) npm run build --silent </dev/null ;;
  *) echo "build-channel: unknown mode $mode" >&2; exit 2 ;;
esac
zab=$(find dist -maxdepth 1 -name '*.zab' -newer "$marker" -print | head -n 1)
rm -f "$marker"
if [ -z "$zab" ]; then
  echo "build-channel: the $mode build wrote no new .zab into $src/dist" >&2
  exit 1
fi
cp "$zab" "$out/"
echo "build-channel: $mode $(basename "$zab") -> $out"
