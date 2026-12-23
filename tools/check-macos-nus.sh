#!/bin/bash
# Run from Terminal on macOS. Local build, no third-party dependencies.
set -eu
tools_dir="$(cd "$(dirname "$0")" && pwd)"
source_file=macos-nus.swift
if [ "${1:-}" = "--tx-control" ]; then
  shift
  if [ "$#" -gt 1 ] || { [ "$#" -eq 1 ] && [ "$1" != "--encrypted" ]; }; then
    echo 'Использование: --tx-control [--encrypted]' >&2
    exit 2
  fi
  source_file=macos-tx-control.swift
fi
build_dir="$(mktemp -d "${TMPDIR:-/tmp}/reticulim-nus.XXXXXX")"
trap 'rm -rf "$build_dir"' EXIT
app="$build_dir/RNode NUS Check.app/Contents"
mkdir -p "$app/MacOS"
cat > "$app/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>local.reticulim.nus-check</string>
<key>CFBundleExecutable</key><string>nus-check</string>
<key>CFBundleName</key><string>RNode NUS Check</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>NSBluetoothAlwaysUsageDescription</key><string>Проверка подписки Nordic UART TX с выбранной RNode или тестовым сервисом Mac.</string>
</dict></plist>
PLIST
xcrun swiftc -module-cache-path "$build_dir/modules" "$tools_dir/$source_file" -o "$app/MacOS/nus-check"
"$app/MacOS/nus-check" "$@"
