import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'

/**
 * The one-liner installer against the Wails Update Manifest (#771). The macOS tools that need the
 * host — `uname`, `sysctl`, `curl`, `shasum`, `ditto`, `open`, `pgrep`, `defaults` — are stubbed in
 * a temporary `PATH`, because the properties worth proving are the script's own decisions: refusing
 * Intel, picking the darwin/arm64 artifact, refusing a size or SHA-512 mismatch, replacing an
 * existing install instead of nesting one, and never installing what it could not verify. None of
 * that needs a Mac.
 */
const script = fileURLToPath(new URL('./install.sh', import.meta.url))
const directories = []

function workspace(options = {}) {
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
    sha512: createHash('sha512').update(archiveBytes).digest('base64'),
    wrong: createHash('sha512').update('a substituted archive').digest('base64')
  }

  const manifest = {
    schemaVersion: 1,
    version: '1.2.3',
    channel: 'stable',
    publishedAt: '2026-12-18T00:00:00Z',
    artifacts: [
      {
        url: 'https://example.test/DutyTracker-1.2.3-arm64.zip',
        platform: 'darwin',
        arch: 'arm64',
        filename: 'DutyTracker-1.2.3-arm64.zip',
        size: archiveBytes.byteLength,
        digestAlgo: 'sha512',
        digest: digests.sha512,
        signatureAlgo: 'ed25519ph',
        signature: 'unused-by-the-installer'
      }
    ]
  }

  const writeManifest = (value = manifest) => {
    writeFileSync(join(release, 'latest.json'), `${JSON.stringify(value, null, 2)}\n`)
  }

  writeManifest()

  const stub = (name, body) => {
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
  */latest.json) cp "$FAKE_RELEASE/latest.json" "$out" ;;
  *) cp "$FAKE_RELEASE/archive.zip" "$out" ;;
esac`
  )
  stub('shasum', 'echo "$FAKE_SHA512  $3"')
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

  const run = (args = [], extraEnvironment = {}) => {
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
        FAKE_SHA512:
          options.reportedSha512 ??
          createHash('sha512').update(archiveBytes).digest('hex'),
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

  return { root, home, applications, manifest, digests, writeManifest, run }
}

function curlCalls(root) {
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

    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /Usage: install\.sh \[options\]/)
    assert.match(result.stdout, /--version/)
    assert.match(result.stdout, /--no-launch/)
    assert.equal(curlCalls(files.root).length, 0)
    assert.equal(existsSync(files.applications), false)
  })

  it('refuses an unknown option instead of installing the latest release', () => {
    const files = workspace()
    const result = files.run(['--versoin', '1.2.3'])

    assert.equal(result.status, 2)
    assert.match(result.stderr, /unknown option: --versoin/)
    assert.match(result.stderr, /Usage: install\.sh \[options\]/)
    assert.equal(curlCalls(files.root).length, 0)
    assert.equal(existsSync(files.applications), false)
  })

  it('refuses --version without a version argument', () => {
    const files = workspace()
    const result = files.run(['--version'])

    assert.equal(result.status, 2)
    assert.match(result.stderr, /--version requires a version argument/)
    assert.equal(curlCalls(files.root).length, 0)
  })

  it('names a missing prerequisite tool before downloading anything', () => {
    const files = workspace({ omitStub: 'curl' })
    const result = files.run([], { PATH: join(files.root, 'bin') })

    assert.equal(result.status, 1)
    assert.match(result.stderr, /required tool 'curl' was not found/)
    assert.equal(curlCalls(files.root).length, 0)
  })

  it('refuses a --version that is not MAJOR.MINOR.PATCH, downloading nothing', () => {
    const files = workspace()

    for (const bad of ['v', 'foo', '1.2', '1.2.3.4', '../../x', '01.2.3', '1.02.3', '1.2.03']) {
      const result = files.run(['--version', bad])

      assert.equal(result.status, 2, bad)
      assert.match(result.stderr, /--version must be a version like 0\.1\.8/)
      assert.equal(curlCalls(files.root).length, 0, bad)
    }
  })

  it('pins against a custom releases base with a trailing slash', () => {
    const files = workspace()
    const result = files.run(['--version', '1.2.3'], {
      DUTY_TRACKER_RELEASES_URL: 'https://example.test/custom/'
    })

    assert.equal(result.status, 0, result.stderr)
    assert.equal(curlCalls(files.root)[0], 'https://example.test/custom/download/v1.2.3/latest.json')
  })

  it('installs a pinned version from its own release tag, leading v optional', () => {
    const files = workspace()
    const result = files.run(['--version', 'v1.2.3'])

    assert.equal(result.status, 0, result.stderr)
    assert.equal(
      curlCalls(files.root)[0],
      'https://example.test/releases/download/v1.2.3/latest.json'
    )
    assert.equal(existsSync(join(files.applications, 'Duty Tracker.app')), true)
  })

  it('accepts a zero first component, as in the real 0.1.8 release', () => {
    const files = workspace()
    const result = files.run(['--version', 'v0.1.8'])

    assert.equal(result.status, 0, result.stderr)
    assert.equal(
      curlCalls(files.root)[0],
      'https://example.test/releases/download/v0.1.8/latest.json'
    )
  })

  it('installs without launching when --no-launch is given', () => {
    const files = workspace()
    const result = files.run(['--no-launch'])

    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stderr, /Not launching/)
    assert.equal(existsSync(join(files.applications, 'Duty Tracker.app')), true)
    assert.equal(existsSync(join(files.root, 'open.log')), false)
  })

  it('reports each step on stderr and the result with next steps on stdout', () => {
    const files = workspace()
    const result = files.run()

    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stderr, /Fetching the release manifest/)
    assert.match(result.stderr, /Downloading Duty Tracker 1\.2\.3/)
    assert.match(result.stderr, /Verifying the download \(SHA-512\)/)
    assert.match(result.stderr, /Launching Duty Tracker/)
    assert.match(result.stdout, /Duty Tracker 1\.2\.3 installed in/)
    assert.match(result.stdout, /Re-run this command anytime to update or reinstall/)
    assert.match(result.stdout, /To uninstall/)
  })

  it('selects the darwin/arm64 artifact from artifacts[] among other platforms', () => {
    const files = workspace()
    files.manifest.artifacts.unshift({
      url: 'https://example.test/DutyTracker-1.2.3-linux-amd64.zip',
      platform: 'linux',
      arch: 'amd64',
      size: 1,
      digestAlgo: 'sha512',
      digest: files.digests.wrong
    })
    files.manifest.artifacts.push({
      url: 'https://example.test/DutyTracker-1.2.3-darwin-amd64.zip',
      platform: 'darwin',
      arch: 'amd64',
      size: 1,
      digestAlgo: 'sha512',
      digest: files.digests.wrong
    })
    files.writeManifest()

    const result = files.run()

    assert.equal(result.status, 0, result.stderr)
    assert.equal(existsSync(join(files.applications, 'Duty Tracker.app')), true)
    assert.deepEqual(curlCalls(files.root), [
      'https://example.test/releases/latest/download/latest.json',
      'https://example.test/DutyTracker-1.2.3-arm64.zip'
    ])
  })

  it('reads a compact Wails manifest without a JSON parser', () => {
    const files = workspace()
    writeFileSync(join(files.root, 'release/latest.json'), JSON.stringify(files.manifest))

    const result = files.run()

    assert.equal(result.status, 0, result.stderr)
    assert.equal(existsSync(join(files.applications, 'Duty Tracker.app')), true)
  })

  it('names the installed version it replaces, and still reinstalls the same version', () => {
    const withInstalledPlist = (files) => {
      const installed = join(files.applications, 'Duty Tracker.app')

      mkdirSync(join(installed, 'Contents'), { recursive: true })
      writeFileSync(
        join(installed, 'Contents/Info.plist'),
        'not a real plist; the defaults stub answers'
      )

      return installed
    }

    const upgrading = workspace({ installedVersion: '1.2.2' })
    const installed = withInstalledPlist(upgrading)
    const upgrade = upgrading.run()

    assert.equal(upgrade.status, 0, upgrade.stderr)
    assert.match(upgrade.stderr, /Replacing Duty Tracker 1\.2\.2 with 1\.2\.3/)
    assert.equal(existsSync(join(installed, 'Contents/MacOS/bundle')), true)

    const reinstalling = workspace({ installedVersion: '1.2.3' })
    const reinstallTarget = withInstalledPlist(reinstalling)
    const reinstall = reinstalling.run()

    assert.equal(reinstall.status, 0, reinstall.stderr)
    assert.match(reinstall.stderr, /Reinstalling Duty Tracker 1\.2\.3/)
    assert.equal(existsSync(join(reinstallTarget, 'Contents/MacOS/bundle')), true)
  })

  it('refuses a manifest whose matching artifact size is not a number', () => {
    const files = workspace()
    files.manifest.artifacts[0].size = 'abc'
    files.writeManifest()

    const result = files.run()

    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /not a number/)
    assert.equal(existsSync(files.applications), false)
    assert.equal(curlCalls(files.root).length, 1)
  })

  it('refuses a manifest with no darwin/arm64 artifact before downloading anything', () => {
    const files = workspace()
    files.manifest.artifacts[0].platform = 'linux'
    files.manifest.artifacts[0].arch = 'amd64'
    files.writeManifest()

    const result = files.run()

    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /no darwin\/arm64 artifact/)
    assert.equal(existsSync(files.applications), false)
    assert.equal(curlCalls(files.root).length, 1)
  })

  it('refuses a manifest digest algorithm other than sha512', () => {
    const files = workspace()
    files.manifest.artifacts[0].digestAlgo = 'sha256'
    files.writeManifest()

    const result = files.run()

    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /digestAlgo/)
    assert.equal(existsSync(files.applications), false)
    assert.equal(curlCalls(files.root).length, 1)
  })

  it('verifies the release, installs it into ~/Applications and launches it', () => {
    const files = workspace()
    const result = files.run()

    assert.equal(result.status, 0, result.stderr)

    const installed = join(files.applications, 'Duty Tracker.app')

    assert.equal(existsSync(join(installed, 'Contents/MacOS/bundle')), true)
    assert.equal(readFileSync(join(files.root, 'open.log'), 'utf8').trim(), installed)
    assert.match(result.stdout, /Duty Tracker 1\.2\.3 installed/)
    assert.equal(curlCalls(files.root).length, 2)
  })

  it('replaces an existing install instead of nesting one, so a re-run is safe', () => {
    const files = workspace()
    const installed = join(files.applications, 'Duty Tracker.app')

    mkdirSync(join(installed, 'Contents'), { recursive: true })
    writeFileSync(join(installed, 'Contents/previous-install'), 'old')

    const first = files.run()
    const second = files.run()

    assert.equal(first.status, 0, first.stderr)
    assert.equal(second.status, 0, second.stderr)
    assert.equal(existsSync(join(installed, 'Contents/previous-install')), false)
    assert.equal(existsSync(`${installed}.previous`), false)
    assert.equal(readFileSync(join(installed, 'Contents/MacOS/bundle'), 'utf8').trim(), 'bundle 1')
  })

  it('replaces an Electron-era bundle in place and preserves the database directory', () => {
    const files = workspace()
    const installed = join(files.applications, 'Duty Tracker.app')
    const dataDir = join(files.home, 'Library/Application Support/Duty Tracker')
    const database = join(dataDir, 'duty-tracker.db')

    mkdirSync(join(installed, 'Contents/Resources'), { recursive: true })
    writeFileSync(join(installed, 'Contents/Resources/app.asar'), 'old electron')
    mkdirSync(dataDir, { recursive: true })
    writeFileSync(database, 'existing duty history')

    const result = files.run()

    assert.equal(result.status, 0, result.stderr)
    assert.equal(existsSync(join(installed, 'Contents/Resources/app.asar')), false)
    assert.equal(readFileSync(database, 'utf8'), 'existing duty history')
  })

  it('refuses an Intel Mac before downloading anything', () => {
    const files = workspace({ arch: 'x86_64', appleSilicon: false })
    const result = files.run()

    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /Apple silicon/)
    assert.match(result.stderr, /Intel Mac/)
    assert.equal(existsSync(files.applications), false)
    assert.equal(curlCalls(files.root).length, 0)
  })

  it('installs on an Apple silicon Mac from a Rosetta shell, where uname reports x86_64', () => {
    const files = workspace({ arch: 'x86_64', appleSilicon: true })
    const result = files.run()

    assert.equal(result.status, 0, result.stderr)
    assert.equal(existsSync(join(files.applications, 'Duty Tracker.app')), true)
  })

  it('refuses a host that is not macOS', () => {
    const files = workspace({ os: 'Linux', arch: 'aarch64' })
    const result = files.run()

    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /macOS/)
    assert.equal(existsSync(files.applications), false)
  })

  it('refuses an archive whose size does not match the manifest before unpacking', () => {
    const files = workspace()
    files.manifest.artifacts[0].size = 999
    files.writeManifest()

    const result = files.run()

    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /Refusing a partial or substituted archive/)
    assert.equal(existsSync(files.applications), false)
    assert.equal(curlCalls(files.root).length, 2)
  })

  it('refuses a SHA-512 digest mismatch and installs nothing', () => {
    const files = workspace()
    files.manifest.artifacts[0].digest = files.digests.wrong
    files.writeManifest()

    const result = files.run()

    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /SHA-512/)
    assert.equal(existsSync(files.applications), false)
    assert.equal(existsSync(join(files.root, 'open.log')), false)
  })

  it('refuses when shasum reports a different SHA-512', () => {
    const files = workspace({ reportedSha512: 'f'.repeat(128) })
    const result = files.run()

    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /SHA-512/)
    assert.equal(existsSync(files.applications), false)
  })

  it('refuses to replace a running app, rather than deleting the live bundle', () => {
    const files = workspace({ running: true })
    mkdirSync(join(files.applications, 'Duty Tracker.app/Contents'), { recursive: true })
    writeFileSync(join(files.applications, 'Duty Tracker.app/Contents/running'), 'live')

    const result = files.run()

    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /Quit it/)
    assert.equal(
      existsSync(join(files.applications, 'Duty Tracker.app/Contents/running')),
      true
    )
    assert.equal(existsSync(join(files.root, 'open.log')), false)
  })

  it('finds a running app whose path holds regular-expression metacharacters', () => {
    const bundleName = 'Duty Tracker [1].app'
    const files = workspace({ bundleName, running: true })
    mkdirSync(join(files.applications, bundleName, 'Contents'), { recursive: true })
    writeFileSync(join(files.applications, bundleName, 'Contents/running'), 'live')

    const result = files.run()

    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /Quit it/)
    assert.equal(
      existsSync(join(files.applications, bundleName, 'Contents/running')),
      true
    )
    assert.equal(existsSync(join(files.root, 'open.log')), false)
  })

  it('refuses an archive that does not hold exactly one .app bundle', () => {
    const files = workspace({ bundles: 0 })
    const result = files.run()

    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /exactly one \.app/)
    assert.equal(existsSync(files.applications), false)
  })

  it('refuses a manifest whose archive URL is not HTTPS', () => {
    const files = workspace()
    files.manifest.artifacts[0].url = 'http://example.test/DutyTracker-1.2.3-arm64.zip'
    files.writeManifest()

    const result = files.run()

    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /non-HTTPS/)
    assert.equal(existsSync(files.applications), false)
  })
})
