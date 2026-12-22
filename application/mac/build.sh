#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$(uname)" == Darwin ]] || { echo "Construction sur macOS uniquement." >&2; exit 1; }
[[ "$(node -p 'process.versions.node.split(".")[0]')" == 24 ]] || { echo "Node.js 24 requis." >&2; exit 1; }
out="${1:-$(mktemp -d "${TMPDIR:-/tmp}/ideosphere.XXXXXXXX")}"
mkdir -p "$out"
out="$(cd "$out" && pwd)"
app="$out/Idéosphère.app"
contents="$app/Contents"
runtime="$contents/Resources/service"
[[ ! -e "$app" ]] || { echo "Choisissez un nouveau dossier de construction." >&2; exit 1; }
npm run build
mkdir -p "$contents/MacOS" "$runtime" "$out/App.iconset"
cp mac/Info.plist "$contents/Info.plist"
cp "$(command -v node)" "$contents/MacOS/node"
cp package.json package-lock.json "$runtime/"
(cd "$runtime" && npm ci --offline --omit=dev --ignore-scripts --no-audit --no-fund --logs-dir="$out/npmlogs")
cp -R dist "$runtime/dist"
swiftc -swift-version 5 -module-cache-path "$out/swift-modules" mac/Ideosphere.swift mac/Keychain.swift mac/Dictation.swift -o "$contents/MacOS/Ideosphere"
swiftc -swift-version 5 -module-cache-path "$out/swift-modules" mac/Icon.swift -o "$out/icon-maker"
"$out/icon-maker" "$out/App.iconset"
iconutil -c icns "$out/App.iconset" -o "$contents/Resources/Ideosphere.icns"
codesign -s - --force --timestamp=none "$app"
codesign --verify --deep --strict "$app"
echo "$app"
