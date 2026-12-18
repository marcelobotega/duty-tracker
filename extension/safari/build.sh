#!/usr/bin/env bash
# Generates the Safari 18+ macOS wrapper app for the Duty Tracker MyHR extension.
#
# Safari cannot load an unpacked WebExtension: it needs a native app that embeds the extension
# bundle. This script stages the runtime files, runs Apple's `safari-web-extension-converter` and,
# with --build, compiles the generated project with `xcodebuild`. The staged copy lives in a
# temporary directory and the source in extension/ is never modified.
#
# Requires macOS with full Xcode: the converter ships with Xcode, not with the Command Line Tools.
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
EXT_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd)"

APP_NAME="Duty Tracker MyHR"
BUNDLE_ID="dev.marcelorodrigo.duty-tracker.myhr-safari"
RUNTIME_FILES=(manifest.json content.js adf-bridge.js styles.css)

OUT_DIR=""
DO_BUILD=0
DO_OPEN=0
SIGN_IDENTITY=""
TEAM_ID=""

usage() {
  cat <<EOF
Usage: extension/safari/build.sh [options]

Generates a Safari 18+ macOS wrapper app for the runtime extension files
(${RUNTIME_FILES[*]}) with safari-web-extension-converter, then optionally
builds it with xcodebuild.

Options:
  --out <dir>         Directory for the generated Xcode project
                      (default: extension/safari/dist)
  --build             Compile the generated macOS app with xcodebuild
  --open              Open the generated .xcodeproj in Xcode
  --sign <identity>   Code signing identity for --build, for example
                      "Apple Development" or "Developer ID Application: Name (TEAMID)".
                      Without it the app is built unsigned (CODE_SIGNING_ALLOWED=NO).
  --team <team-id>    DEVELOPMENT_TEAM for --build; requires --sign
  --help, -h          Show this help

Examples:
  ./extension/safari/build.sh
  ./extension/safari/build.sh --open
  ./extension/safari/build.sh --build
  ./extension/safari/build.sh --build --sign "Apple Development" --team ABCDE12345
EOF
}

die() {
  echo "error: $*" >&2
  exit 1
}

resolve_path() {
  case "$1" in
    /*) printf '%s\n' "$1" ;;
    *) printf '%s\n' "$PWD/$1" ;;
  esac
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --help | -h)
      usage
      exit 0
      ;;
    --out)
      [[ $# -ge 2 ]] || die "--out needs a directory argument"
      OUT_DIR="$2"
      shift 2
      ;;
    --build)
      DO_BUILD=1
      shift
      ;;
    --open)
      DO_OPEN=1
      shift
      ;;
    --sign)
      [[ $# -ge 2 ]] || die "--sign needs a code signing identity"
      SIGN_IDENTITY="$2"
      shift 2
      ;;
    --team)
      [[ $# -ge 2 ]] || die "--team needs a team identifier"
      TEAM_ID="$2"
      shift 2
      ;;
    *)
      echo "error: unknown option: $1" >&2
      echo >&2
      usage >&2
      exit 2
      ;;
  esac
done

if [[ -n "$TEAM_ID" && -z "$SIGN_IDENTITY" ]]; then
  die "--team needs --sign"
fi

if [[ "$(uname -s)" != "Darwin" ]]; then
  die "Safari wrappers can only be generated on macOS (uname -s reports $(uname -s)).
       Use Chrome/Chromium or Firefox 128+ for this extension on other platforms."
fi

command -v xcrun >/dev/null 2>&1 ||
  die "xcrun is not on PATH; install the Xcode command line tools with: xcode-select --install"

if ! xcrun --find safari-web-extension-converter >/dev/null 2>&1; then
  cat >&2 <<'EOF'
error: safari-web-extension-converter was not found.
       It ships with Xcode; the Command Line Tools do not include it.
       Install Xcode from the App Store, point the toolchain at it:
         sudo xcode-select --switch /Applications/Xcode.app
       and check the result with:
         xcrun --find safari-web-extension-converter
EOF
  exit 1
fi

if (( DO_BUILD )); then
  if ! xcrun --find xcodebuild >/dev/null 2>&1; then
    die "xcodebuild was not found; --build needs full Xcode" \
      "(sudo xcode-select --switch /Applications/Xcode.app)"
  fi
fi

if ! command -v node >/dev/null 2>&1; then
  die "node is not on PATH; it strips browser_specific_settings from the staged manifest"
fi

[[ -n "$OUT_DIR" ]] || OUT_DIR="$SCRIPT_DIR/dist"
OUT_DIR="$(resolve_path "$OUT_DIR")"
mkdir -p "$OUT_DIR"

for file in "${RUNTIME_FILES[@]}"; do
  [[ -f "$EXT_DIR/$file" ]] || die "missing runtime file: extension/$file"
done

STAGING_DIR="$(mktemp -d "${TMPDIR:-/tmp}/duty-tracker-safari.XXXXXX")"
cleanup() {
  rm -rf "$STAGING_DIR"
}
trap cleanup EXIT INT TERM

echo "==> Staging runtime files for Safari"
for file in "${RUNTIME_FILES[@]}"; do
  cp "$EXT_DIR/$file" "$STAGING_DIR/$file"
  echo "    ok  $file"
done

# Firefox-only keys have no meaning in a Safari manifest and only add converter noise.
node -e '
const fs = require("node:fs");
const file = process.argv[1];
const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
delete manifest.browser_specific_settings;
fs.writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
' "$STAGING_DIR/manifest.json"
echo "    ok  dropped browser_specific_settings from the staged manifest"

echo "==> Converting with safari-web-extension-converter"
xcrun safari-web-extension-converter "$STAGING_DIR" \
  --project-location "$OUT_DIR" \
  --app-name "$APP_NAME" \
  --bundle-identifier "$BUNDLE_ID" \
  --macos-only \
  --no-open \
  --no-prompt \
  --copy-resources \
  --force

PROJECT_DIR="$OUT_DIR/$APP_NAME/$APP_NAME.xcodeproj"
PROJECT_FILE=""
for candidate in "$PROJECT_DIR/project.xcproj" "$PROJECT_DIR/project.pbxproj"; do
  if [[ -f "$candidate" ]]; then
    PROJECT_FILE="$candidate"
    break
  fi
done
[[ -n "$PROJECT_FILE" ]] || die "the converter did not produce $PROJECT_DIR"

# Xcode 27's converter builds the host app identifier from the app name and the extension
# identifier from --bundle-identifier, which leaves the app as <prefix>.<App-Name> and the
# embedded extension as <bundle-id>.Extension. Those do not nest, so the build fails its
# "embedded binary's bundle identifier is not prefixed with the parent app's" check.
# Rewrite both to the requested identity pair; a converter that already emits this pair is a no-op.
node -e '
const fs = require("node:fs");
const [file, bundleId] = process.argv.slice(1);
const extensionId = `${bundleId}.Extension`;
const text = fs.readFileSync(file, "utf8");
let changed = 0;
const next = text.replace(
  /(PRODUCT_BUNDLE_IDENTIFIER["\s]*(?::|=)\s*")([^"]*)(")/g,
  (match, head, value, tail) => {
    const replacement = value.endsWith(".Extension") ? extensionId : bundleId;
    if (replacement !== value) changed += 1;
    return `${head}${replacement}${tail}`;
  }
);
const ids = [...next.matchAll(/PRODUCT_BUNDLE_IDENTIFIER["\s]*(?::|=)\s*"([^"]*)"/g)].map((m) => m[1]);
if (!ids.includes(bundleId) || !ids.includes(extensionId)) {
  throw new Error(`unexpected bundle identifiers after patching: ${ids.join(", ")}`);
}
fs.writeFileSync(file, next);
console.error(`    ok  bundle identifiers ${bundleId} and ${extensionId} (${changed} rewritten)`);
' "$PROJECT_FILE" "$BUNDLE_ID"

echo "==> Generated $PROJECT_DIR"

if (( DO_BUILD )); then
  echo "==> Building the macOS app with xcodebuild"
  BUILD_SETTINGS=(
    -configuration Debug
    -destination "platform=macOS"
    -derivedDataPath "$OUT_DIR/DerivedData"
  )
  if [[ -n "$SIGN_IDENTITY" ]]; then
    BUILD_SETTINGS+=(
      "CODE_SIGN_IDENTITY=$SIGN_IDENTITY"
      CODE_SIGNING_REQUIRED=YES
      CODE_SIGNING_ALLOWED=YES
    )
    if [[ -n "$TEAM_ID" ]]; then
      BUILD_SETTINGS+=("DEVELOPMENT_TEAM=$TEAM_ID")
    fi
  else
    BUILD_SETTINGS+=(CODE_SIGNING_ALLOWED=NO)
  fi
  xcodebuild -project "$PROJECT_DIR" -scheme "$APP_NAME" "${BUILD_SETTINGS[@]}" build
  echo "==> Built $OUT_DIR/DerivedData/Build/Products/Debug/$APP_NAME.app"
fi

echo
echo "Next steps"
echo "  1. Open $PROJECT_DIR in Xcode and press Run, or run: open '$PROJECT_DIR'"
echo "  2. In Safari: Settings -> Extensions -> $APP_NAME, then enable it."
echo "  3. Grant this site in the same pane (Safari asks per site), then reload MyHR."
if [[ -z "$SIGN_IDENTITY" ]]; then
  echo "  Unsigned builds also need Develop -> Allow Unsigned Extensions,"
  echo "  which resets on every Safari restart."
fi

if (( DO_OPEN )); then
  echo "==> Opening $PROJECT_DIR"
  open "$PROJECT_DIR"
fi
