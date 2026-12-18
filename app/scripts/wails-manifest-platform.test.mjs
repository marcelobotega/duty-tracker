import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'

/**
 * `scripts/wails-manifest-platform.mjs` fills in the `platform`/`arch` that `wails3 updater manifest`
 * leaves unset for `DutyTracker-<version>-arm64.zip`, and refuses a manifest the app could not
 * select or verify (#771).
 */
const script = fileURLToPath(new URL('./wails-manifest-platform.mjs', import.meta.url))
const directories = []

function manifest(overrides = {}) {
  return {
    schemaVersion: 1,
    version: '1.2.3',
    channel: 'stable',
    publishedAt: '2026-12-18T00:00:00Z',
    artifacts: [
      {
        url: 'https://example.test/DutyTracker-1.2.3-arm64.zip',
        filename: 'DutyTracker-1.2.3-arm64.zip',
        size: 12,
        digestAlgo: 'sha512',
        digest: 'ZGlnZXN0',
        signatureAlgo: 'ed25519ph',
        signature: 'c2ln',
        ...overrides
      }
    ]
  }
}

function run(value) {
  const root = mkdtempSync(join(tmpdir(), 'duty-tracker-manifest-test-'))
  const path = join(root, 'latest.json')

  directories.push(root)
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`)

  const result = spawnSync(process.execPath, [script, path, 'darwin', 'arm64'], {
    encoding: 'utf8'
  })

  return { result, path }
}

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

describe('scripts/wails-manifest-platform.mjs', () => {
  it('adds explicit darwin/arm64 fields to an unsigned-platform artifact', () => {
    const { result, path } = run(manifest())

    assert.equal(result.status, 0, result.stderr)
    const written = JSON.parse(readFileSync(path, 'utf8'))
    assert.equal(written.artifacts[0].platform, 'darwin')
    assert.equal(written.artifacts[0].arch, 'arm64')
  })

  it('accepts fields that are already darwin/arm64', () => {
    const { result, path } = run(manifest({ platform: 'darwin', arch: 'arm64' }))

    assert.equal(result.status, 0, result.stderr)
    const written = JSON.parse(readFileSync(path, 'utf8'))
    assert.equal(written.artifacts[0].platform, 'darwin')
    assert.equal(written.artifacts[0].arch, 'arm64')
  })

  it('refuses a conflicting platform or arch', () => {
    for (const override of [{ platform: 'linux' }, { arch: 'amd64' }]) {
      const { result } = run(manifest(override))

      assert.notEqual(result.status, 0)
      assert.match(result.stderr, /artifact (platform|arch) is/)
    }
  })

  it('refuses an artifact that is not HTTPS, not sha512, or unsigned', () => {
    const invalid = [
      [{ url: 'http://example.test/DutyTracker-1.2.3-arm64.zip' }, /not HTTPS/],
      [{ digestAlgo: 'sha256' }, /digestAlgo/],
      [{ digest: '' }, /no SHA-512 digest/],
      [{ signature: '' }, /no signature/]
    ]

    for (const [override, pattern] of invalid) {
      const { result } = run(manifest(override))

      assert.notEqual(result.status, 0)
      assert.match(result.stderr, pattern)
    }
  })
})
