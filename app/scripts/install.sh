#!/bin/sh
# Installs a Duty Tracker release into ~/Applications and launches it (#508): the latest release
# by default, or the one named by --version. Run with --help for the options.
#
#   curl -fsSL https://github.com/marcelorodrigo/duty-tracker/releases/latest/download/install.sh | sh
#
# No `sudo`, no administrator prompt, and no Gatekeeper dialog: the app is written to a directory the
# account owns, and a `curl` download carries no `com.apple.quarantine` attribute — only a browser
# download does.
#
# The installer reads the same pure Wails Update Manifest (`latest.json`) the app's updater reads,
# selects the `artifacts[]` entry for `platform: "darwin"` and `arch: "arm64"`, and checks the
# archive's size and SHA-512 digest against it before unpacking anything (#738, #771). It does
# **not** verify the manifest's Ed25519ph signature: that needs the compiled-in public key and a
# verifier, neither of which is available to a shell script, so TLS from the release host is what
# authenticates this download. The app's own updater verifies the signature before it swaps a
# bundle; the installer is the path for a first install, where there is no trusted bundle to do it.
#
# It is safe to re-run: an existing install is replaced in place, not duplicated, preserving the
# database in ~/Library/Application Support/Duty Tracker. It reads the manifest's top-level `version`
# and the matching artifact's `url`, `size`, `digestAlgo` (must be `sha512`) and base64 `digest`.
#
# The environment is read so the script can be rehearsed without touching the network or ~/Applications:
#   DUTY_TRACKER_RELEASES_URL   where latest.json and the archive live (default: the latest release)
#   DUTY_TRACKER_APPLICATIONS_DIR   install destination (default: ~/Applications)
#   NO_COLOR   disable colored output (color is also off whenever stderr is not a terminal)
set -eu

RELEASES_URL="${DUTY_TRACKER_RELEASES_URL:-https://github.com/marcelorodrigo/duty-tracker/releases/latest/download}"
APPLICATIONS_DIR="${DUTY_TRACKER_APPLICATIONS_DIR:-$HOME/Applications}"

# NO_COLOR / TERM=dumb opt out of color entirely; each helper additionally paints only onto a
# terminal stream, so piped output stays plain and logs parse cleanly.
if [ -z "${NO_COLOR:-}" ] && [ "${TERM:-}" != 'dumb' ]; then
  # Bold variants, not the dim base colors: those are barely legible on dark themes.
  accent="$(printf '\033[1;34m')"
  danger="$(printf '\033[1;31m')"
  good="$(printf '\033[1;32m')"
  reset="$(printf '\033[0m')"
else
  accent=''
  danger=''
  good=''
  reset=''
fi

error_line() {
  if [ -t 2 ]; then
    printf '%sinstall:%s %s\n' "$danger" "$reset" "$1" >&2
  else
    printf 'install: %s\n' "$1" >&2
  fi
}

fail() {
  error_line "$1"
  exit 1
}

# Steps go to stderr and the result to stdout, so stdout stays parseable.
info() {
  if [ -t 2 ]; then
    printf '%s==>%s %s\n' "$accent" "$reset" "$1" >&2
  else
    printf '==> %s\n' "$1" >&2
  fi
}

completed() {
  if [ -t 1 ]; then
    printf '%s✓%s %s\n' "$good" "$reset" "$1"
  else
    printf '✓ %s\n' "$1"
  fi
}

# MAJOR.MINOR.PATCH and nothing else: exactly two dots, digits elsewhere, no empty component and
# no leading zero (the release-please tag pattern, so a tag that can exist).
is_release_version() {
  case "$1" in
    ''|*[!0-9.]*|.*|*.|*..*|*.*.*.*) return 1 ;;
    *.*.*) ;;
    *) return 1 ;;
  esac
  rest="${1#*.}"
  for part in "${1%%.*}" "${rest%%.*}" "${rest#*.}"; do
    case "$part" in
      0|[1-9]*) ;;
      *) return 1 ;;
    esac
  done
}

usage() {
  cat <<'EOF'
Duty Tracker installer

Usage: install.sh [options]

Options:
    -h, --help              Display this help message
    --version <version>     Install a specific release (e.g. 0.1.8; a leading v is optional)
                            instead of the latest release
    --no-launch             Install without launching the app afterwards

Environment:
    DUTY_TRACKER_RELEASES_URL       Release base URL (default: the latest release on GitHub)
    DUTY_TRACKER_APPLICATIONS_DIR   Install destination (default: ~/Applications)
    NO_COLOR                        Disable colored output

Examples:
    curl -fsSL https://github.com/marcelorodrigo/duty-tracker/releases/latest/download/install.sh | sh
    curl -fsSL https://github.com/marcelorodrigo/duty-tracker/releases/latest/download/install.sh | sh -s -- --version 0.1.8
    curl -fsSL https://github.com/marcelorodrigo/duty-tracker/releases/latest/download/install.sh | sh -s -- --no-launch
EOF
}

fail_usage() {
  error_line "$1"
  usage >&2
  exit 2
}

requested_version=''
launch=true
while [ "$#" -gt 0 ]; do
  case "$1" in
    -h|--help)
      usage
      exit 0
      ;;
    --version)
      case "${2:-}" in
        ''|-*) fail_usage '--version requires a version argument' ;;
      esac
      if ! is_release_version "${2#v}"; then
        fail_usage "--version must be a version like 0.1.8 (got '$2')"
      fi
      requested_version="${2#v}"
      shift 2
      ;;
    --no-launch)
      launch=false
      shift
      ;;
    *)
      fail_usage "unknown option: $1"
      ;;
  esac
done

# A pinned version reads that release's own manifest, which carries the same
# size/SHA-512 checks as the latest release's.
if [ -n "$requested_version" ]; then
  case "$RELEASES_URL" in
    */) RELEASES_URL="${RELEASES_URL%/}" ;;
  esac
  case "$RELEASES_URL" in
    */latest/download) RELEASES_URL="${RELEASES_URL%/latest/download}/download/v$requested_version" ;;
    *) RELEASES_URL="$RELEASES_URL/download/v$requested_version" ;;
  esac
fi

# Reads `version` plus the first `artifacts[]` entry matching platform darwin and arch arm64 from a
# Wails Update Manifest without `jq` (macOS has no guaranteed JSON parser). Values come out one per
# line: version, url, size, digestAlgo, digest. The awk scanner tracks JSON strings and braces so
# pretty-printed and compact manifests both work.
manifest_artifact() {
  awk '
    function field(obj, key, re, s) {
      re = "\"" key "\"[[:space:]]*:[[:space:]]*\"[^\"]*\""
      if (match(obj, re)) {
        s = substr(obj, RSTART, RLENGTH)
        sub(/^[^:]*:[[:space:]]*"/, "", s)
        sub(/"$/, "", s)
        return s
      }
      re = "\"" key "\"[[:space:]]*:[[:space:]]*-?[0-9]+"
      if (match(obj, re)) {
        s = substr(obj, RSTART, RLENGTH)
        sub(/^[^:]*:[[:space:]]*/, "", s)
        return s
      }
      return ""
    }
    { doc = doc $0 "\n" }
    END {
      pos = index(doc, "\"artifacts\"")
      if (pos == 0) exit 1
      version = field(substr(doc, 1, pos - 1), "version")
      rest = substr(doc, pos)
      arr = index(rest, "[")
      if (arr == 0) exit 1
      rest = substr(rest, arr + 1)
      depth = 1
      current = ""
      in_string = 0
      escaped = 0
      for (i = 1; i <= length(rest); i++) {
        c = substr(rest, i, 1)
        if (in_string) {
          current = current c
          if (escaped) escaped = 0
          else if (c == "\\") escaped = 1
          else if (c == "\"") in_string = 0
          continue
        }
        if (c == "\"") {
          in_string = 1
          if (depth >= 1) current = current c
          continue
        }
        if (depth == 1) {
          if (c == "]") break
          if (c == "{") {
            depth = 2
            current = c
          }
          continue
        }
        current = current c
        if (c == "{") {
          depth++
        } else if (c == "}") {
          depth--
          if (depth == 1) {
            p = tolower(field(current, "platform"))
            a = tolower(field(current, "arch"))
            if (p == "darwin" && a == "arm64") {
              print version
              print field(current, "url")
              print field(current, "size")
              print tolower(field(current, "digestAlgo"))
              print field(current, "digest")
              exit 0
            }
            current = ""
          }
        }
      }
      exit 1
    }
  ' "$1"
}

[ "$(uname -s)" = 'Darwin' ] || fail "Duty Tracker is a macOS app, and this host reports $(uname -s)."

# Named up front, so a stripped-down PATH fails here instead of as a bare
# `command not found` halfway through the download.
required_tools='curl shasum ditto pgrep sysctl base64 od'
if [ "$launch" = true ]; then
  required_tools="$required_tools open"
fi
for tool in $required_tools; do
  command -v "$tool" >/dev/null 2>&1 ||
    fail "required tool '$tool' was not found. macOS ships it, so install the Xcode Command Line Tools (xcode-select --install) and run this again."
done

# `uname -m` is `x86_64` in a Rosetta shell on an Apple silicon Mac, so the hardware flag decides.
if [ "$(uname -m)" != 'arm64' ] && [ "$(sysctl -n hw.optional.arm64 2>/dev/null || echo 0)" != '1' ]; then
  fail "Duty Tracker is built for Apple silicon (arm64) Macs, and this is an Intel Mac. There is no Intel build to install."
fi

work="$(mktemp -d "${TMPDIR:-/tmp}/duty-tracker-install.XXXXXX")"
trap 'rm -rf "$work"' EXIT INT TERM

info "Fetching the release manifest"
manifest="$work/latest.json"
curl -fsSL --connect-timeout 10 --retry 3 --retry-delay 2 --retry-all-errors \
  "$RELEASES_URL/latest.json" -o "$manifest" ||
  fail "could not download the release manifest from $RELEASES_URL/latest.json"

artifact="$(manifest_artifact "$manifest")" ||
  fail "the release manifest has no darwin/arm64 artifact; refusing to install from it."
version="$(printf '%s\n' "$artifact" | sed -n '1p')"
url="$(printf '%s\n' "$artifact" | sed -n '2p')"
size="$(printf '%s\n' "$artifact" | sed -n '3p')"
digest_algo="$(printf '%s\n' "$artifact" | sed -n '4p')"
digest="$(printf '%s\n' "$artifact" | sed -n '5p')"

[ -n "$version" ] && [ -n "$url" ] && [ -n "$size" ] && [ -n "$digest_algo" ] && [ -n "$digest" ] ||
  fail "the release manifest's darwin/arm64 artifact is missing a field; refusing to install from it."
case "$url" in
  https://*) ;;
  *) fail "the release manifest points at a non-HTTPS archive ($url); refusing to install from it." ;;
esac
[ "$digest_algo" = 'sha512' ] ||
  fail "the release manifest's darwin/arm64 artifact digestAlgo is '$digest_algo', not sha512; refusing to install from it."
# The size feeds shell arithmetic below; a non-numeric value must fail here, not there.
case "$size" in
  *[!0-9]*) fail "the release manifest's size ($size) is not a number; refusing to install from it." ;;
esac

size_mb=$((size / 1048576))
if [ "$size_mb" -ge 1 ]; then
  size_display="$size_mb MiB"
else
  size_display="$size bytes"
fi
info "Downloading Duty Tracker $version ($size_display)"
archive="$work/update.zip"
# No `--progress-bar`: curl draws it as wide as the terminal and appends its error text to the bar's
# line, so a failed download wraps and drifts over the next lines. `-s` keeps every message whole.
curl -fsSL --connect-timeout 10 --retry 3 --retry-delay 2 --retry-all-errors "$url" -o "$archive" ||
  fail "could not download $url"

actual_size="$(wc -c <"$archive" | tr -d '[:space:]')"
[ "$actual_size" = "$size" ] ||
  fail "the download is $actual_size bytes, and the manifest says $size. Refusing a partial or substituted archive."

info "Verifying the download (SHA-512)"
actual_sha512="$(shasum -a 512 "$archive" | cut -d ' ' -f 1 | tr '[:upper:]' '[:lower:]')"
# The manifest's digest is base64; convert it to the hex spelling shasum prints. `base64 -d` covers
# current macOS and GNU systems, `-D` older macOS releases.
expected_sha512="$({ printf '%s' "$digest" | base64 -d 2>/dev/null || printf '%s' "$digest" | base64 -D 2>/dev/null; } | od -An -tx1 | tr -d ' \n')"
[ "$actual_sha512" = "$expected_sha512" ] ||
  fail "the download's SHA-512 is $actual_sha512, and the manifest says $digest. Refusing a corrupted or substituted archive."

unpacked="$work/unpacked"
mkdir -p "$unpacked"
# `ditto`, not `unzip`: the bundle's symlinks and extended attributes are part of its ad-hoc
# signature, and a plain unzip loses them, which makes the copy refuse to launch.
info "Unpacking the release archive"
ditto -x -k "$archive" "$unpacked" || fail "could not unpack the release archive."

bundles=0
bundle=''
for candidate in "$unpacked"/*.app; do
  [ -d "$candidate" ] || continue
  bundles=$((bundles + 1))
  bundle="$candidate"
done
[ "$bundles" -eq 1 ] ||
  fail "the release archive must contain exactly one .app bundle, and this one contains $bundles."

mkdir -p "$APPLICATIONS_DIR" || fail "could not create $APPLICATIONS_DIR."

target="$APPLICATIONS_DIR/$(basename "$bundle")"
# `pgrep -f` reads a regular expression, so a path such as `Duty Tracker [1].app` has to be quoted
# before it is matched literally. `]` leads the bracket expression; the backslash is escaped too.
pgrep_pattern="$(printf '%s' "$target/Contents/MacOS/" | sed 's/[][\\.^$*+?(){}|]/\\&/g')"
# Replacing a running bundle deletes the files under the live process. The menu-bar app is easy to
# forget about, so a re-run while it is open stops here rather than halfway through a swap.
if pgrep -f "$pgrep_pattern" >/dev/null 2>&1; then
  fail "Duty Tracker is running from $target. Quit it, then run this again."
fi

# Display only: naming the version being replaced must never skip the reinstall, which is
# also the repair path when an update could not replace the bundle. `defaults` is deliberately
# not a required tool: it only feeds this line, so a PATH without it degrades to the plain
# Installing line instead of failing the install.
installed_version=''
if [ -e "$target/Contents/Info.plist" ]; then
  installed_version="$(defaults read "$target/Contents/Info.plist" CFBundleShortVersionString 2>/dev/null || true)"
fi
if [ -n "$installed_version" ] && [ "$installed_version" != "$version" ]; then
  info "Replacing Duty Tracker $installed_version with $version in $target"
elif [ -n "$installed_version" ]; then
  info "Reinstalling Duty Tracker $version in $target"
else
  info "Installing Duty Tracker $version into $target"
fi
previous=''
if [ -e "$target" ]; then
  previous="$target.previous"
  rm -rf "$previous"
  mv "$target" "$previous" || fail "could not replace the existing install at $target."
fi

if ! mv "$bundle" "$target"; then
  # A partially written `$target` would swallow the restore below, so clear it first.
  rm -rf "$target"
  [ -z "$previous" ] || mv "$previous" "$target"
  fail "could not move the app into $target."
fi

[ -z "$previous" ] || rm -rf "$previous"

completed "Duty Tracker $version installed in $target."
printf '  Re-run this command anytime to update or reinstall; your data in ~/Library/Application Support/Duty Tracker is kept.\n'
printf '  To uninstall: quit Duty Tracker, then delete the app at %s.\n' "$target"

if [ "$launch" = true ]; then
  info "Launching Duty Tracker"
  open "$target" || fail "Duty Tracker $version is installed in $target, but macOS could not launch it."
else
  info "Not launching (--no-launch)"
fi
