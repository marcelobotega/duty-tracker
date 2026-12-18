import { spawnSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { parseManifest, verifyManifestSignature } from '../../../src/main/updater/manifest'

/**
 * The release script and manifest verifier check the same four fields (#507). Running the script and
 * verifying its output catches the two sides drifting.
 */
const script = fileURLToPath(new URL('../../../../scripts/sign-manifest.mjs', import.meta.url))
const directories: string[] = []

function workspace(archive = Buffer.from('a release archive')): {
  directory: string
  archivePath: string
  manifestPath: string
  keyPath: string
  publicKey: string
} {
  const directory = mkdtempSync(join(tmpdir(), 'duty-tracker-sign-test-'))
  const archivePath = join(directory, 'DutyTracker-1.0.0.zip')
  const manifestPath = join(directory, 'latest.json')
  const keyPath = join(directory, 'signing-key.pem')
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')

  directories.push(directory)
  writeFileSync(archivePath, archive)
  writeFileSync(keyPath, privateKey.export({ format: 'pem', type: 'pkcs8' }))

  return {
    directory,
    archivePath,
    manifestPath,
    keyPath,
    publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64')
  }
}

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

describe('scripts/sign-manifest.mjs', () => {
  it('signs the archive’s size and checksum into a manifest the app verifies', () => {
    const files = workspace()
    const result = spawnSync(
      process.execPath,
      [
        script,
        '--archive',
        files.archivePath,
        '--version',
        '1.0.0',
        '--url',
        'https://github.com/marcelorodrigo/duty-tracker/releases/download/v1.0.0/DutyTracker-1.0.0.zip',
        '--out',
        files.manifestPath,
        '--key',
        files.keyPath
      ],
      { encoding: 'utf8' }
    )

    expect(result.status, result.stderr).toBe(0)

    const manifest = parseManifest(JSON.parse(readFileSync(files.manifestPath, 'utf8')))

    expect(manifest).toMatchObject({ version: '1.0.0', size: 17 })
    expect(verifyManifestSignature(manifest, files.publicKey)).toBe(true)

    // The version is inside the signature: editing it after the fact is refused.
    expect(verifyManifestSignature({ ...manifest, version: '9.9.9' }, files.publicKey)).toBe(false)
  })

  it('refuses a malformed or non-HTTPS URL before signing', () => {
    const files = workspace()

    for (const url of ['not-a-url', 'http://example.test/app.zip', 'https://']) {
      const result = spawnSync(
        process.execPath,
        [
          script,
          '--archive',
          files.archivePath,
          '--version',
          '1.0.0',
          '--url',
          url,
          '--out',
          files.manifestPath,
          '--key',
          files.keyPath
        ],
        { encoding: 'utf8' }
      )

      expect(result.status, `${url}: ${result.stderr}`).not.toBe(0)
    }
  })

  it('refuses to write a manifest without a key, rather than producing an unsigned one', () => {
    const files = workspace()
    const result = spawnSync(
      process.execPath,
      [
        script,
        '--archive',
        files.archivePath,
        '--version',
        '1.0.0',
        '--url',
        'https://example.test/app.zip',
        '--out',
        files.manifestPath
      ],
      { encoding: 'utf8', env: { ...process.env, DUTY_TRACKER_SIGNING_KEY: '' } }
    )

    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('no signing key')
  })
})
