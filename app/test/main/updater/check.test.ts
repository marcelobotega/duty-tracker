import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import {
  UpdateIntegrityError,
  checkForUpdate,
  recheckPendingUpdate,
  type UpdateCheckOptions,
  type UpdateSource
} from '../../../src/main/updater/check'
import { signingPayload, type UpdateManifest } from '../../../src/main/updater/manifest'

const keyPair = generateKeyPairSync('ed25519')
const stranger = generateKeyPairSync('ed25519')
const publicKey = keyPair.publicKey.export({ format: 'der', type: 'spki' }).toString('base64')

const ARCHIVE = Buffer.from('the signed archive bytes')
const MANIFEST_URL = 'https://example.test/latest.json'

function digest(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function manifest(overrides: Partial<UpdateManifest> = {}, signingKey = keyPair.privateKey) {
  const unsigned = {
    version: '1.1.0',
    url: 'https://example.test/app.zip',
    size: ARCHIVE.byteLength,
    sha256: digest(ARCHIVE),
    ...overrides
  }

  return {
    ...unsigned,
    signature: sign(null, signingPayload({ ...unsigned, signature: '' }), signingKey).toString(
      'base64'
    )
  }
}

function options(overrides: Partial<UpdateCheckOptions> = {}): {
  readonly options: UpdateCheckOptions
  readonly source: { fetchManifest: ReturnType<typeof vi.fn>; download: ReturnType<typeof vi.fn> }
  readonly stage: ReturnType<typeof vi.fn>
} {
  const source = {
    fetchManifest: vi.fn<UpdateSource['fetchManifest']>(async () => manifest()),
    download: vi.fn<UpdateSource['download']>(async () => ARCHIVE)
  }
  const stage = vi.fn(async () => '/tmp/staged/Duty Tracker.app')

  return {
    source,
    stage,
    options: {
      currentVersion: '1.0.0',
      manifestUrl: MANIFEST_URL,
      publicKey,
      source,
      stage,
      ...overrides
    }
  }
}

describe('checkForUpdate', () => {
  it('discards a manifest signed by anyone but the trusted key, before downloading anything', async () => {
    const setup = options()
    setup.source.fetchManifest.mockResolvedValue(manifest({}, stranger.privateKey))

    const outcome = await checkForUpdate(setup.options)

    expect(outcome.kind).toBe('invalid')
    expect(setup.source.download).not.toHaveBeenCalled()
    expect(setup.stage).not.toHaveBeenCalled()
  })

  it('discards an archive whose checksum does not match, and never unpacks it', async () => {
    const setup = options()
    setup.source.download.mockResolvedValue(Buffer.alloc(ARCHIVE.length, 'x'))

    const outcome = await checkForUpdate(setup.options)

    expect(outcome).toEqual({
      kind: 'invalid',
      message: expect.stringContaining('checksum')
    })
    expect(setup.stage).not.toHaveBeenCalled()
  })

  it('discards an archive of the wrong size before hashing it', async () => {
    const setup = options()
    setup.source.download.mockResolvedValue(ARCHIVE.subarray(0, 3))

    const outcome = await checkForUpdate(setup.options)

    expect(outcome).toEqual({
      kind: 'invalid',
      message: expect.stringContaining('size')
    })
    expect(setup.stage).not.toHaveBeenCalled()
  })

  it('reports an unreachable manifest as offline rather than as a bad update', async () => {
    const setup = options()
    setup.source.fetchManifest.mockRejectedValue(new Error('getaddrinfo ENOTFOUND'))

    const outcome = await checkForUpdate(setup.options)

    expect(outcome).toEqual({ kind: 'offline', message: 'getaddrinfo ENOTFOUND' })
    expect(setup.stage).not.toHaveBeenCalled()
  })

  it('reports an unreachable archive as offline too, without staging it', async () => {
    const setup = options()
    setup.source.download.mockRejectedValue(new Error('socket hang up'))

    const outcome = await checkForUpdate(setup.options)

    expect(outcome.kind).toBe('offline')
    expect(setup.stage).not.toHaveBeenCalled()
  })

  it('discards an archive the transport rejected as malformed, rather than calling it offline', async () => {
    const setup = options()
    setup.source.download.mockRejectedValue(
      new UpdateIntegrityError('the update archive announced 5 bytes, expected 3')
    )

    const outcome = await checkForUpdate(setup.options)

    expect(outcome).toEqual({
      kind: 'invalid',
      message: 'the update archive announced 5 bytes, expected 3'
    })
    expect(setup.stage).not.toHaveBeenCalled()
  })

  it('treats a missing or unreadable manifest as invalid, not as current', async () => {
    const setup = options()
    setup.source.fetchManifest.mockResolvedValue(null)

    expect((await checkForUpdate(setup.options)).kind).toBe('invalid')
  })

  it('refuses to downgrade, so a stale release cannot roll the app back', async () => {
    const setup = options()
    setup.source.fetchManifest.mockResolvedValue(manifest({ version: '0.9.0' }))

    const outcome = await checkForUpdate(setup.options)

    expect(outcome).toEqual({ kind: 'refused', version: '0.9.0', reason: 'downgrade' })
    expect(setup.source.download).not.toHaveBeenCalled()
    expect(setup.stage).not.toHaveBeenCalled()
  })

  it('answers the running version when the published one is the same', async () => {
    const setup = options({ currentVersion: '1.1.0' })
    setup.source.fetchManifest.mockResolvedValue(manifest({ version: '1.1.0' }))

    expect(await checkForUpdate(setup.options)).toEqual({ kind: 'up-to-date', version: '1.1.0' })
    expect(setup.source.download).not.toHaveBeenCalled()
  })

  it('stages a verified newer archive and names the bundle it produced', async () => {
    const outcome = await checkForUpdate(options().options)

    expect(outcome).toEqual({
      kind: 'ready',
      version: '1.1.0',
      bundle: '/tmp/staged/Duty Tracker.app'
    })
  })

  it('does not download when the caller turned updates off while the manifest was in flight', async () => {
    const setup = options({ shouldDownload: () => false })

    const outcome = await checkForUpdate(setup.options)

    expect(outcome).toEqual({ kind: 'failed', message: 'Automatic updates are off.' })
    expect(setup.source.download).not.toHaveBeenCalled()
    expect(setup.stage).not.toHaveBeenCalled()
  })

  it('reports a staging failure instead of claiming an update is ready', async () => {
    const setup = options()
    setup.stage.mockRejectedValue(new Error('the update archive must contain exactly one .app'))

    const outcome = await checkForUpdate(setup.options)

    expect(outcome).toEqual({
      kind: 'failed',
      message: 'the update archive must contain exactly one .app'
    })
  })
})

describe('recheckPendingUpdate', () => {
  function recheck(setup: ReturnType<typeof options>, pendingVersion = '1.1.0') {
    return recheckPendingUpdate({
      currentVersion: '1.0.0',
      manifestUrl: MANIFEST_URL,
      publicKey,
      source: setup.source as unknown as UpdateSource,
      pendingVersion
    })
  }

  it('keeps a pending update the published manifest still names', async () => {
    const setup = options()

    expect(await recheck(setup)).toBe('keep')
    expect(setup.source.download).not.toHaveBeenCalled()
  })

  it.each([
    ['a newer release supersedes', '1.2.0'],
    ['the published manifest no longer names', '1.0.5'],
    ['the running build has caught up with', '1.0.0']
  ])('discards a pending update %s', async (_label, version) => {
    const setup = options()
    setup.source.fetchManifest.mockResolvedValue(manifest({ version }))

    expect(await recheck(setup)).toBe('discard')
  })

  it('keeps the pending update when the manifest cannot be reached', async () => {
    const setup = options()
    setup.source.fetchManifest.mockRejectedValue(new Error('getaddrinfo ENOTFOUND'))

    expect(await recheck(setup)).toBe('keep')
  })

  it('keeps the pending update when the fresh manifest cannot be trusted', async () => {
    const setup = options()
    setup.source.fetchManifest.mockResolvedValue(manifest({}, stranger.privateKey))

    expect(await recheck(setup)).toBe('keep')
  })
})
