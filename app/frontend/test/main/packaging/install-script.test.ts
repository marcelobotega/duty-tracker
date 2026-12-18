import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

/**
 * The one-liner installer (#508): "a stranger installs the app with one command, without an admin
 * prompt and without Gatekeeper". Every macOS tool it calls — `uname`, `sysctl`, `curl`, `shasum`,
 * `ditto`, `open`, `pgrep`, `defaults` — is stubbed in a temporary `PATH`, because the properties
 * worth proving are the script's own decisions: refusing Intel, refusing a checksum mismatch,
 * replacing an existing install instead of nesting one, and never installing what it could not
 * verify. None of that needs a Mac.
 */
const script = fileURLToPath(new URL('../../../../scripts/install.sh', import.meta.url))
const directories: string[] = []

interface WorkspaceOptions {
  readonly os?: string
  readonly arch?: string
  readonly appleSilicon?: boolean
  /** What the `shasum` stub reports; the default is the archive's real digest, the manifest's value. */
  readonly reportedSha256?: string
  /** How many `.app` bundles the `ditto` stub unpacks. */
  readonly bundles?: number
  /** The `.app` name the `ditto` stub unpacks; a metacharacter-heavy name is a real install path. */
  readonly bundleName?: string
  /** Whether the `pgrep` stub finds the app running, by matching its pattern as `pgrep` does. */
  readonly running?: boolean
  /** What the `defaults` stub reports as the installed bundle's version. */
  readonly installedVersion?: string
  /** A tool to leave unstubbed, for the prerequisite-check case. */
  readonly omitStub?: string
}

interface Workspace {
  readonly root: string
  readonly home: string
  readonly applications: string
  run(args?: string[], extraEnvironment?: Record<string, string>): { status: number | null; stdout: string; stderr: string }
}

function workspace(options: WorkspaceOptions = {}): Workspace {
  const root = mkdtempSync(join(tmpdir(), 'duty-tracker-install-test-'))
  const home = join(root, 'home')
  const bin = join(root, 'bin')
  const release = join(root, 'release')
  const applications = join(home, 'Applications')

  directories.push(root)

  for (const directory of [home, bin, release]) {
    mkdirSync(directory, { recursive: true })
  }

  const archive = join(release, 'DutyTracker-1.2.3-arm64.zip')
  const archiveBytes = Buffer.from('a release archive')

  writeFileSync(archive, archiveBytes)

  const digests = {
    sha256: createHash('sha256').update(archiveBytes).digest('hex'),
    // What a substituted or corrupted download would hash to.
    wrong: 'f'.repeat(64)
  }

  writeFileSync(
    join(release, 'manifest.json'),
    `${JSON.stringify(
      {
        version: '1.2.3',
        url: 'https://example.test/DutyTracker-1.2.3-arm64.zip',
        size: archiveBytes.byteLength,
        sha256: digests.sha256,
        signature: 'unused-by-the-installer'
      },
      null,
      2
    )}\n`
  )

  const stub = (name: string, body: string): void => {
    if (options.omitStub === name) return

    const path = join(bin, name)

    writeFileSync(path, `#!/bin/sh\n${body}\n`)
    chmodSync(path, 0o755)
  }

  stub(
    'uname',
    `case "$1" in
  -s) echo "${options.os ?? 'Darwin'}" ;;
  -m) echo "${options.arch ?? 'arm64'}" ;;
  *) echo "${options.os ?? 'Darwin'}" ;;
esac`
  )
  stub('sysctl', `echo "${options.appleSilicon === false ? 0 : 1}"`)
  stub(
    'curl',
    `out=''
url=''
while [ "$#" -gt 0 ]; do
  case "$1" in
    -o) shift; out="$1" ;;
    -*) ;;
    *) url="$1" ;;
  esac
  shift
done
printf '%s\\n' "$url" >> "$FAKE_CURL_LOG"
case "$url" in
  */latest.json) cp "$FAKE_RELEASE/manifest.json" "$out" ;;
  *) cp "$FAKE_RELEASE/archive.zip" "$out" ;;
esac`
  )
  stub('shasum', 'echo "$FAKE_SHA256  $3"')
  stub(
    'ditto',
    `dest=''
for argument in "$@"; do dest="$argument"; done
mkdir -p "$dest"
bundle=1
while [ "$bundle" -le "$FAKE_BUNDLES" ]; do
  mkdir -p "$dest/$FAKE_BUNDLE_NAME/Contents/MacOS"
  printf 'bundle %s\\n' "$bundle" > "$dest/$FAKE_BUNDLE_NAME/Contents/MacOS/bundle"
  bundle=$((bundle + 1))
done`
  )
  // `pgrep -f` reads a regular expression, so the stub matches its pattern as `pgrep` would: an
  // installer that forgets to quote a metacharacter in the path stops finding the running copy.
  stub(
    'pgrep',
    `pattern=''
while [ "$#" -gt 0 ]; do
  case "$1" in
    -f) shift; pattern="$1" ;;
    -*) ;;
  esac
  shift
done
printf '%s\\n' "$FAKE_PROCESSES" | grep -E "$pattern" > /dev/null`
  )
  stub('open', 'printf \'%s\\n\' "$1" >> "$FAKE_OPEN_LOG"')
  stub('defaults', 'echo "$FAKE_INSTALLED_VERSION"')

  const run: Workspace['run'] = (args = [], extraEnvironment = {}) => {
    rmSync(join(root, 'curl.log'), { force: true })
    rmSync(join(root, 'open.log'), { force: true })

    // `/bin/sh`, not `sh`: the prerequisite case runs with a bin-only PATH, which cannot
    // resolve the shell by name.
    const result = spawnSync('/bin/sh', [script, ...args], {
      encoding: 'utf8',
      env: {
        ...process.env,
        // Pinned so an ambient value in the caller's environment cannot redirect the install.
        DUTY_TRACKER_APPLICATIONS_DIR: applications,
        HOME: home,
        PATH: `${bin}:/usr/bin:/bin:/usr/sbin:/sbin`,
        FAKE_RELEASE: release,
        FAKE_CURL_LOG: join(root, 'curl.log'),
        FAKE_OPEN_LOG: join(root, 'open.log'),
        FAKE_SHA256: options.reportedSha256 ?? digests.sha256,
        FAKE_INSTALLED_VERSION: options.installedVersion ?? '',
        FAKE_BUNDLES: String(options.bundles ?? 1),
        FAKE_BUNDLE_NAME: options.bundleName ?? 'Duty Tracker.app',
        FAKE_PROCESSES:
          options.running === true
            ? join(applications, options.bundleName ?? 'Duty Tracker.app', 'Contents/MacOS/Duty Tracker')
            : '',
        DUTY_TRACKER_RELEASES_URL: 'https://example.test/releases/latest/download',
        ...extraEnvironment
      }
    })

    return { status: result.status, stdout: result.stdout, stderr: result.stderr }
  }

  // The `curl` stub copies from a fixed archive name; the manifest names the release's own.
  writeFileSync(join(release, 'archive.zip'), archiveBytes)

  return { root, home, applications, run }
}

function curlCalls(root: string): string[] {
  const path = join(root, 'curl.log')

  return existsSync(path) ? readFileSync(path, 'utf8').trim().split('\n').filter(Boolean) : []
}

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

describe('scripts/install.sh', () => {
  it('prints usage and installs nothing for --help', () => {
    const files = workspace()
    const result = files.run(['--help'])

    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain('Usage: install.sh [options]')
    expect(result.stdout).toContain('--version')
    expect(result.stdout).toContain('--no-launch')
    expect(curlCalls(files.root)).toHaveLength(0)
    expect(existsSync(files.applications)).toBe(false)
  })

  it('refuses an unknown option instead of installing the latest release', () => {
    const files = workspace()
    const result = files.run(['--versoin', '1.2.3'])

    expect(result.status).toBe(2)
    expect(result.stderr).toContain('unknown option: --versoin')
    expect(result.stderr).toContain('Usage: install.sh [options]')
    expect(curlCalls(files.root)).toHaveLength(0)
    expect(existsSync(files.applications)).toBe(false)
  })

  it('refuses --version without a version argument', () => {
    const files = workspace()
    const result = files.run(['--version'])

    expect(result.status).toBe(2)
    expect(result.stderr).toContain('--version requires a version argument')
    expect(curlCalls(files.root)).toHaveLength(0)
  })

  it('names a missing prerequisite tool before downloading anything', () => {
    const files = workspace({ omitStub: 'curl' })
    const result = files.run([], { PATH: join(files.root, 'bin') })

    expect(result.status).toBe(1)
    expect(result.stderr).toContain("required tool 'curl' was not found")
    expect(curlCalls(files.root)).toHaveLength(0)
  })

  it('refuses a --version that is not MAJOR.MINOR.PATCH, downloading nothing', () => {
    const files = workspace()

    for (const bad of ['v', 'foo', '1.2', '1.2.3.4', '../../x', '01.2.3', '1.02.3', '1.2.03']) {
      const result = files.run(['--version', bad])

      expect(result.status, bad).toBe(2)
      expect(result.stderr).toContain('--version must be a version like 0.1.8')
      expect(curlCalls(files.root), bad).toHaveLength(0)
    }
  })

  it('pins against a custom releases base with a trailing slash', () => {
    const files = workspace()
    const result = files.run(['--version', '1.2.3'], { DUTY_TRACKER_RELEASES_URL: 'https://example.test/custom/' })

    expect(result.status, result.stderr).toBe(0)
    expect(curlCalls(files.root)[0]).toBe('https://example.test/custom/download/v1.2.3/latest.json')
  })

  it('installs a pinned version from its own release tag, leading v optional', () => {
    const files = workspace()
    const result = files.run(['--version', 'v1.2.3'])

    expect(result.status, result.stderr).toBe(0)
    expect(curlCalls(files.root)[0]).toBe('https://example.test/releases/download/v1.2.3/latest.json')
    expect(existsSync(join(files.applications, 'Duty Tracker.app'))).toBe(true)
  })

  it('accepts a zero first component, as in the real 0.1.8 release', () => {
    const files = workspace()
    const result = files.run(['--version', 'v0.1.8'])

    expect(result.status, result.stderr).toBe(0)
    expect(curlCalls(files.root)[0]).toBe('https://example.test/releases/download/v0.1.8/latest.json')
  })

  it('installs without launching when --no-launch is given', () => {
    const files = workspace()
    const result = files.run(['--no-launch'])

    expect(result.status, result.stderr).toBe(0)
    expect(result.stderr).toContain('Not launching')
    expect(existsSync(join(files.applications, 'Duty Tracker.app'))).toBe(true)
    expect(existsSync(join(files.root, 'open.log'))).toBe(false)
  })

  it('reports each step on stderr and the result with next steps on stdout', () => {
    const files = workspace()
    const result = files.run()

    expect(result.status, result.stderr).toBe(0)
    expect(result.stderr).toContain('Fetching the release manifest')
    expect(result.stderr).toContain('Downloading Duty Tracker 1.2.3')
    expect(result.stderr).toContain('Verifying the download')
    expect(result.stderr).toContain('Launching Duty Tracker')
    expect(result.stdout).toContain('Duty Tracker 1.2.3 installed in')
    expect(result.stdout).toContain('Re-run this command anytime to update or reinstall')
    expect(result.stdout).toContain('To uninstall')
  })

  it('names the installed version it replaces, and still reinstalls the same version', () => {
    const withInstalledPlist = (files: Workspace): string => {
      const installed = join(files.applications, 'Duty Tracker.app')

      mkdirSync(join(installed, 'Contents'), { recursive: true })
      writeFileSync(join(installed, 'Contents/Info.plist'), 'not a real plist; the defaults stub answers')

      return installed
    }

    const upgrading = workspace({ installedVersion: '1.2.2' })
    const installed = withInstalledPlist(upgrading)
    const upgrade = upgrading.run()

    expect(upgrade.status, upgrade.stderr).toBe(0)
    expect(upgrade.stderr).toContain('Replacing Duty Tracker 1.2.2 with 1.2.3')
    expect(existsSync(join(installed, 'Contents/MacOS/bundle'))).toBe(true)

    const reinstalling = workspace({ installedVersion: '1.2.3' })
    const reinstallTarget = withInstalledPlist(reinstalling)
    const reinstall = reinstalling.run()

    expect(reinstall.status, reinstall.stderr).toBe(0)
    expect(reinstall.stderr).toContain('Reinstalling Duty Tracker 1.2.3')
    expect(existsSync(join(reinstallTarget, 'Contents/MacOS/bundle'))).toBe(true)
  })

  it('refuses a manifest whose size is not a number', () => {
    const files = workspace()

    writeFileSync(
      join(files.root, 'release/manifest.json'),
      readFileSync(join(files.root, 'release/manifest.json'), 'utf8').replace(/"size": \d+/, '"size": "abc"')
    )

    const result = files.run()

    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('not a number')
    expect(existsSync(files.applications)).toBe(false)
  })

  it('verifies the release, installs it into ~/Applications and launches it', () => {
    const files = workspace()
    const result = files.run()

    expect(result.status, result.stderr).toBe(0)

    const installed = join(files.applications, 'Duty Tracker.app')

    expect(existsSync(join(installed, 'Contents/MacOS/bundle'))).toBe(true)
    expect(readFileSync(join(files.root, 'open.log'), 'utf8').trim()).toBe(installed)
    expect(result.stdout).toContain('Duty Tracker 1.2.3 installed')
    expect(curlCalls(files.root)).toHaveLength(2)
  })

  it('replaces an existing install instead of nesting one, so a re-run is safe', () => {
    const files = workspace()
    const installed = join(files.applications, 'Duty Tracker.app')

    mkdirSync(join(installed, 'Contents'), { recursive: true })
    writeFileSync(join(installed, 'Contents/previous-install'), 'old')

    const first = files.run()
    const second = files.run()

    expect(first.status, first.stderr).toBe(0)
    expect(second.status, second.stderr).toBe(0)
    expect(existsSync(join(installed, 'Contents/previous-install'))).toBe(false)
    expect(existsSync(`${installed}.previous`)).toBe(false)
    expect(readFileSync(join(installed, 'Contents/MacOS/bundle'), 'utf8').trim()).toBe('bundle 1')
  })

  it('refuses an Intel Mac before downloading anything', () => {
    const files = workspace({ arch: 'x86_64', appleSilicon: false })
    const result = files.run()

    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('Apple silicon')
    expect(result.stderr).toContain('Intel Mac')
    expect(existsSync(files.applications)).toBe(false)
    expect(curlCalls(files.root)).toHaveLength(0)
  })

  it('installs on an Apple silicon Mac from a Rosetta shell, where uname reports x86_64', () => {
    const files = workspace({ arch: 'x86_64', appleSilicon: true })
    const result = files.run()

    expect(result.status, result.stderr).toBe(0)
    expect(existsSync(join(files.applications, 'Duty Tracker.app'))).toBe(true)
  })

  it('refuses a host that is not macOS', () => {
    const files = workspace({ os: 'Linux', arch: 'aarch64' })
    const result = files.run()

    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('macOS')
    expect(existsSync(files.applications)).toBe(false)
  })

  it('refuses a checksum mismatch and installs nothing', () => {
    const files = workspace({ reportedSha256: 'wrong' })
    const result = files.run()

    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('SHA-256')
    expect(existsSync(files.applications)).toBe(false)
    expect(existsSync(join(files.root, 'open.log'))).toBe(false)
  })

  it('refuses to replace a running app, rather than deleting the live bundle', () => {
    const files = workspace({ running: true })
    mkdirSync(join(files.applications, 'Duty Tracker.app/Contents'), { recursive: true })
    writeFileSync(join(files.applications, 'Duty Tracker.app/Contents/running'), 'live')

    const result = files.run()

    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('Quit it')
    expect(existsSync(join(files.applications, 'Duty Tracker.app/Contents/running'))).toBe(true)
    expect(existsSync(join(files.root, 'open.log'))).toBe(false)
  })

  it('finds a running app whose path holds regular-expression metacharacters', () => {
    const bundleName = 'Duty Tracker [1].app'
    const files = workspace({ bundleName, running: true })
    mkdirSync(join(files.applications, bundleName, 'Contents'), { recursive: true })
    writeFileSync(join(files.applications, bundleName, 'Contents/running'), 'live')

    const result = files.run()

    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('Quit it')
    expect(existsSync(join(files.applications, bundleName, 'Contents/running'))).toBe(true)
    expect(existsSync(join(files.root, 'open.log'))).toBe(false)
  })

  it('refuses an archive that does not hold exactly one .app bundle', () => {
    const files = workspace({ bundles: 0 })
    const result = files.run()

    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('exactly one .app')
    expect(existsSync(files.applications)).toBe(false)
  })

  it('refuses a manifest whose archive URL is not HTTPS', () => {
    const files = workspace()

    writeFileSync(
      join(files.root, 'release/manifest.json'),
      readFileSync(join(files.root, 'release/manifest.json'), 'utf8').replace(
        'https://example.test/DutyTracker-1.2.3-arm64.zip',
        'http://example.test/DutyTracker-1.2.3-arm64.zip'
      )
    )

    const result = files.run()

    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('non-HTTPS')
    expect(existsSync(files.applications)).toBe(false)
  })
})
