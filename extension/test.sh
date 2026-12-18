#!/usr/bin/env bash
# Zero-dependency test runner for the Duty Tracker Chrome extension.
# Uses only Node's built-in `node --check` and `node:test`. No npm install.
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

if ! command -v node >/dev/null 2>&1; then
  echo "error: node is not on PATH" >&2
  exit 1
fi

echo "==> Syntax check"
for file in content.js adf-bridge.js e2e/myhr-e2e.js; do
  node --check "$SCRIPT_DIR/$file"
  echo "    ok  $file"
done

echo "==> Unit tests"
node --test "$SCRIPT_DIR/test/"*.test.mjs
