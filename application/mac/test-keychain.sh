#!/bin/bash
# Run after build:api on macOS. Isolate the synthetic item from the application's service.
set -euo pipefail
cd "$(dirname "$0")/.."
out=$(mktemp -d "${TMPDIR:-/tmp}/ideosphere-test.XXXXXXXX")
service="fr.worklab.ideosphere.tests.$(uuidgen)"
sed "s/fr.worklab.ideosphere.api/$service/" mac/Keychain.swift > "$out/Keychain.swift"
grep -q "private let service = \"$service\"" "$out/Keychain.swift"
cat > "$out/main.swift" <<'SWIFT'
import Foundation
let bridge = KeychainBridge()
let child = Process()
child.environment = ["IDEOSPHERE_KEYCHAIN":"1"]
child.executableURL = URL(fileURLWithPath: CommandLine.arguments[1])
child.arguments = ["-e", CommandLine.arguments[2]]
child.standardInput = bridge.replies
child.standardOutput = bridge.requests
try child.run()
bridge.start()
child.waitUntilExit()
exit(child.terminationStatus)
SWIFT
swiftc -swift-version 5 -module-cache-path "$out/cache" "$out/main.swift" "$out/Keychain.swift" -o "$out/check"
run() {
  "$out/check" "$(command -v node)" "
    const assert = require('node:assert/strict');
    const keys = require('./dist/apps/api/mac-keys').macKeys();
    (async () => { $1 })().then(() => process.exit(0), () => process.exit(1));
  "
}
trap 'run "await keys(\"forget\",\"openai\");"' EXIT
run 'assert.equal(await keys("list"), ""); await keys("save","openai","synthetic-test-one");'
run 'assert.equal(await keys("list"), "openai"); assert.equal(await keys("read","openai"),"synthetic-test-one"); await keys("save","openai","synthetic-test-two");'
run 'assert.equal(await keys("read","openai"),"synthetic-test-two"); await keys("forget","openai");'
run 'assert.equal(await keys("list"), "");'
trap - EXIT
echo "Trousseau isolé : enregistrement, redémarrage, remplacement et retrait vérifiés."
