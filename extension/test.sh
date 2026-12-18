#!/usr/bin/env bash
# Zero-dependency unit runner for the Duty Tracker Chrome extension.
# Uses only Node's built-in `node --check` and `node:test`. No npm install.
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

if ! command -v node >/dev/null 2>&1; then
  echo "error: node is not on PATH" >&2
  exit 1
fi

echo "==> Syntax check"
files=()
while IFS= read -r -d '' file; do
  files+=("$file")
done < <(find "$SCRIPT_DIR" -name '*.js' \
  -not -path "$SCRIPT_DIR/test/*" \
  -not -path "$SCRIPT_DIR/node_modules/*" \
  -not -path "$SCRIPT_DIR/coverage/*" \
  -print0 | sort -z)

if [ "${#files[@]}" -eq 0 ]; then
  echo "error: no JavaScript files found under $SCRIPT_DIR" >&2
  exit 1
fi

for file in "${files[@]}"; do
  rel="${file#"$SCRIPT_DIR"/}"
  node --check "$file"
  echo "    ok  $rel"
done
bash -n "$SCRIPT_DIR/safari/build.sh"
echo "    ok  safari/build.sh"

node -e "JSON.parse(require('node:fs').readFileSync(process.argv[1], 'utf8'))" "$SCRIPT_DIR/manifest.json"
echo "    ok  manifest.json"

echo "==> Unit tests"
shopt -s nullglob
tests=("$SCRIPT_DIR/test/"*.test.mjs)
if [ "${#tests[@]}" -eq 0 ]; then
  echo "error: no test files found under $SCRIPT_DIR/test" >&2
  exit 1
fi

mkdir -p "$SCRIPT_DIR/coverage"
# Coverage is a regression floor for the Node-imported test surface, not a browser coverage
# claim: `content.js` runs in test mode here, while the real panel is covered by the Playwright
# smoke in test/browser/.
node --test \
  --experimental-test-coverage \
  --test-coverage-lines=40 \
  --test-coverage-branches=80 \
  --test-coverage-functions=75 \
  --test-reporter=spec --test-reporter-destination=stdout \
  --test-reporter=lcov --test-reporter-destination="$SCRIPT_DIR/coverage/lcov.info" \
  "${tests[@]}"
