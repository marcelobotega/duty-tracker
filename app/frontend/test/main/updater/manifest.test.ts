import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  checkArchive,
  compareVersions,
  parseManifest,
  signingPayload,
  verifyManifestSignature,
  type UpdateManifest
} from '../../../src/main/updater/manifest'

const keyPair = generateKeyPairSync('ed25519')
const publicKey = keyPair.publicKey.export({ format: 'der', type: 'spki' }).toString('base64')

const ARCHIVE = new Uint8Array([1, 2, 3, 4, 5])

function manifest(overrides: Partial<UpdateManifest> = {}): UpdateManifest {
  const unsigned = {
    version: '1.2.3',
    url: 'https://github.com/marcelorodrigo/duty-tracker/releases/download/v1.2.3/app.zip',
    size: ARCHIVE.byteLength,
    sha256: createHash('sha256').update(ARCHIVE).digest('hex'),
    ...overrides
  }
  const signed = {
    ...unsigned,
    signature: sign(null, signingPayload({ ...unsigned, signature: '' }), keyPair.privateKey).toString(
      'base64'
    )
  }

  return signed
}

describe('the signed update manifest', () => {
  it('accepts a signature made over the four declared fields', () => {
    expect(verifyManifestSignature(manifest(), publicKey)).toBe(true)
  })

  it('rejects a manifest whose version was edited after signing', () => {
    const tampered = { ...manifest(), version: '9.9.9' }

    expect(verifyManifestSignature(tampered, publicKey)).toBe(false)
  })

  it('rejects a signature from another key, which is how an attacker’s manifest arrives', () => {
    const stranger = generateKeyPairSync('ed25519')
    const signed = manifest()
    const strangerSignature = sign(
      null,
      signingPayload(signed),
      stranger.privateKey
    ).toString('base64')

    expect(
      verifyManifestSignature({ ...signed, signature: strangerSignature }, publicKey)
    ).toBe(false)
  })

  it('refuses a plain-HTTP archive URL and a malformed digest', () => {
    expect(() =>
      parseManifest({ ...manifest(), url: 'http://example.com/app.zip' })
    ).toThrow()
    expect(() => parseManifest({ ...manifest(), sha256: 'not-a-digest' })).toThrow()
    expect(() => parseManifest({ ...manifest(), version: 'v1.2.3' })).toThrow()
  })
})

describe('the archive checks', () => {
  it('separates a short archive from a wrong one, so the message can say which', () => {
    expect(checkArchive(ARCHIVE, manifest())).toBe('ok')
    expect(checkArchive(ARCHIVE.subarray(0, 4), manifest())).toBe('size-mismatch')
    expect(checkArchive(ARCHIVE, manifest({ sha256: 'b'.repeat(64) }))).toBe('checksum-mismatch')
  })
})

describe('version ordering', () => {
  it('compares numerically, not as text, so 1.10.0 is newer than 1.9.0', () => {
    expect(compareVersions('1.10.0', '1.9.0')).toBeGreaterThan(0)
    expect(compareVersions('1.9.0', '1.10.0')).toBeLessThan(0)
    expect(compareVersions('1.2.3', '1.2.3')).toBe(0)
    expect(compareVersions('2.0.0', '1.99.99')).toBeGreaterThan(0)
  })

  it('compares segments beyond the safe-integer range without collapsing them', () => {
    expect(compareVersions('9007199254740993.0.0', '9007199254740992.0.0')).toBeGreaterThan(0)
    expect(compareVersions('9007199254740993.0.0', '9007199254740993.0.0')).toBe(0)
    expect(
      compareVersions(
        '123456789012345678901234567890.0.0',
        '12345678901234567890123456789.9.9'
      )
    ).toBeGreaterThan(0)
  })
})
