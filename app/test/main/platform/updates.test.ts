import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MANIFEST_URL } from '../../../src/main/gateway/update'
import type { UpdateManifest } from '../../../src/main/updater/manifest'
import { signingPayload } from '../../../src/main/updater/manifest'

const {
  app,
  showMessageBox,
  trustedKey,
  accessSync,
  mkdtempSync,
  rmSync,
  existsSync,
  readFileSync,
  writeFileSync,
  spawnedChild,
  spawn,
  stageUpdateArchive,
  writeReplacementScript,
  findApplicationBundle,
  unpackArchive,
  updateFetch
} = vi.hoisted(() => {
  const fakeApp = {
    isPackaged: true,
    getVersion: () => '1.0.0',
    getPath: (name: string) => (name === 'exe' ? '/Applications/Duty Tracker.app/Contents/MacOS/Duty Tracker' : '/tmp'),
    quit: vi.fn()
  }
  const spawnedChild = { unref: vi.fn() }

  return {
    app: fakeApp,
    showMessageBox: vi.fn(async () => ({ response: 1, checkboxChecked: false })),
    // The keypair is generated below, before the module under test is imported, and handed to the
    // mocked compiled-in key through this holder: it is what lets a test-signed manifest pass the
    // real signature check in the production wiring.
    trustedKey: { current: '' },
    accessSync: vi.fn<(directory: string, mode: number) => undefined>(() => undefined),
    mkdtempSync: vi.fn<(prefix: string) => string>(() => '/tmp/duty-tracker-update-test'),
    rmSync: vi.fn<(directory: string, options: unknown) => undefined>(() => undefined),
    existsSync: vi.fn<(_path: unknown) => boolean>(() => false),
    readFileSync: vi.fn<(path: unknown, encoding?: unknown) => Buffer>(() => {
      throw new Error('ENOENT')
    }),
    writeFileSync: vi.fn<(path: unknown, data: unknown) => undefined>(() => undefined),
    spawnedChild,
    spawn: vi.fn<
      (command: string, args: readonly string[], options: unknown) => { readonly unref: () => void }
    >(() => spawnedChild),
    stageUpdateArchive: vi.fn(
      async (_archive: Uint8Array, stagingDirectory: string) =>
        `${stagingDirectory}/unpacked/Duty Tracker.app`
    ),
    writeReplacementScript: vi.fn<(scriptPath: string, options: unknown) => undefined>(
      () => undefined
    ),
    findApplicationBundle: vi.fn((directory: string) => `${directory}/Duty Tracker.app`),
    unpackArchive: vi.fn<(_archivePath: string, _destination: string) => Promise<undefined>>(
      async () => undefined
    ),
    updateFetch: vi.fn<(url: string, init?: unknown) => Promise<Response>>(
      async () => new Response('{}', { status: 404 })
    )
  }
})

vi.mock('electron', () => ({ app, dialog: { showMessageBox } }))
vi.mock('node:fs', () => ({
  accessSync,
  constants: { W_OK: 2 },
  mkdtempSync,
  rmSync,
  existsSync,
  readFileSync,
  writeFileSync
}))
vi.mock('node:child_process', () => ({ spawn }))
vi.mock('../../../src/main/updater/install', () => ({
  stageUpdateArchive,
  writeReplacementScript,
  findApplicationBundle,
  unpackArchive
}))
vi.mock('../../../src/main/updater/public-key', () => ({ UPDATE_PUBLIC_KEY: trustedKey.current }))

const keyPair = generateKeyPairSync('ed25519')
const publicKey = keyPair.publicKey.export({ format: 'der', type: 'spki' }).toString('base64')

trustedKey.current = publicKey

const {
  createUpdateChecker,
  createPlatformUpdateChecker,
  updateEligibility,
  bundlePathFromExecutable,
  UPDATE_CHECK_INTERVAL_MS
} = await import('../../../src/main/platform/updates')
const ARCHIVE = Buffer.from('the archive')
const digest = createHash('sha256').update(ARCHIVE).digest('hex')

function manifest(overrides: Partial<UpdateManifest> = {}): UpdateManifest {
  const unsigned = {
    version: '1.1.0',
    url: 'https://example.test/app.zip',
    size: ARCHIVE.byteLength,
    sha256: digest,
    ...overrides
  }

  return {
    ...unsigned,
    signature: sign(null, signingPayload({ ...unsigned, signature: '' }), keyPair.privateKey).toString(
      'base64'
    )
  }
}

interface Harness {
  readonly checker: ReturnType<typeof createUpdateChecker>
  readonly notifyReady: ReturnType<typeof vi.fn>
  readonly install: ReturnType<typeof vi.fn>
  readonly beginInstallOnDispose: ReturnType<typeof vi.fn>
  readonly onDismiss: ReturnType<typeof vi.fn>
  readonly onStagedCleared: ReturnType<typeof vi.fn>
  readonly restorePending: ReturnType<typeof vi.fn>
  readonly fetchManifest: ReturnType<typeof vi.fn>
  readonly download: ReturnType<typeof vi.fn>
  readonly stage: ReturnType<typeof vi.fn>
  readonly schedule: ReturnType<typeof vi.fn>
  readonly unschedule: ReturnType<typeof vi.fn>
  readonly show: ReturnType<typeof vi.fn>
  readonly log: ReturnType<typeof vi.fn>
}

function harness(
  overrides: {
    eligibility?: ReturnType<typeof updateEligibility> | { eligible: true }
    manifest?: UpdateManifest
    downloadError?: Error
    enabled?: boolean
    staged?: { version: string; bundle: string } | null
  } = {}
): Harness {
  const notifyReady = vi.fn()
  const install = vi.fn()
  const beginInstallOnDispose = vi.fn()
  const onDismiss = vi.fn()
  const onStagedCleared = vi.fn()
  const restorePending = vi.fn(async () => overrides.staged ?? null)
  const fetchManifest = vi.fn(async () => overrides.manifest ?? manifest())
  const download = vi.fn(async () => {
    if (overrides.downloadError !== undefined) {
      throw overrides.downloadError
    }

    return ARCHIVE
  })
  const stage = vi.fn(async () => '/tmp/staged/Duty Tracker.app')
  const schedule = vi.fn(() => ({ unref: vi.fn() }) as unknown as ReturnType<typeof setInterval>)
  const unschedule = vi.fn()
  const show = vi.fn(async () => ({ response: 1, checkboxChecked: false }))
  const log = vi.fn()

  return {
    notifyReady,
    install,
    beginInstallOnDispose,
    onDismiss,
    onStagedCleared,
    restorePending,
    fetchManifest,
    download,
    stage,
    schedule,
    unschedule,
    show,
    log,
    checker: createUpdateChecker({
      currentVersion: '1.0.0',
      eligibility: overrides.eligibility ?? { eligible: true },
      source: { fetchManifest, download },
      publicKey,
      stage,
      notifyReady,
      install,
      staged: overrides.staged ?? null,
      enabled: overrides.enabled,
      beginInstallOnDispose,
      onStagedCleared,
      restorePending,
      onDismiss,
      showMessageBox: show,
      setInterval: schedule,
      clearInterval: unschedule,
      log
    })
  }
}

describe('the update checker', () => {
  it('stages a signed update in the background and tells the window, without a dialog', async () => {
    const test = harness()

    test.checker.check({ interactive: false })

    await vi.waitFor(() => expect(test.notifyReady).toHaveBeenCalledWith('1.1.0'))
    expect(test.stage).toHaveBeenCalledOnce()
    expect(test.show).not.toHaveBeenCalled()
  })

  it('offers a restart but makes Later the default, so no form is lost to a stray Return', async () => {
    const test = harness()

    test.checker.check({ interactive: true })

    await vi.waitFor(() => expect(test.show).toHaveBeenCalled())
    expect(test.show).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Update ready',
        buttons: ['Restart to update', 'Later'],
        defaultId: 1,
        cancelId: 1
      })
    )
    // The harness answers "Later": nothing is swapped under the user — but the dismissal is
    // recorded, so this launch stops showing the update in every window.
    await vi.waitFor(() => expect(test.checker.status().dismissed).toBe(true))
    expect(test.onDismiss).toHaveBeenCalledWith('1.1.0')
    expect(test.install).not.toHaveBeenCalled()
  })

  it('installs when the user picks Restart', async () => {
    const test = harness()

    test.show.mockResolvedValue({ response: 0, checkboxChecked: false })
    test.checker.check({ interactive: true })

    await vi.waitFor(() => expect(test.install).toHaveBeenCalledWith('/tmp/staged/Duty Tracker.app'))
  })

  it('restart() is the banner’s path to the staged bundle', async () => {
    const test = harness()

    test.checker.check({ interactive: false })
    await vi.waitFor(() => expect(test.notifyReady).toHaveBeenCalled())

    expect(test.install).not.toHaveBeenCalled()

    await test.checker.restart()

    expect(test.install).toHaveBeenCalledWith('/tmp/staged/Duty Tracker.app')
  })

  it('keeps one restart dialog while the launch check and a menu click overlap', async () => {
    const test = harness()
    let answer: ((value: { response: number; checkboxChecked: boolean }) => void) | undefined

    test.show.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve
        })
    )

    test.checker.check({ interactive: true })
    await vi.waitFor(() => expect(test.show).toHaveBeenCalledOnce())

    test.checker.check({ interactive: true })
    await Promise.resolve()

    expect(test.show).toHaveBeenCalledOnce()

    answer?.({ response: 1, checkboxChecked: false })
    test.show.mockImplementation(async () => ({ response: 1, checkboxChecked: false }))

    // Once the dialog has resolved the next check is allowed to offer the update again.
    await vi.waitFor(() => {
      test.checker.check({ interactive: true })
      expect(test.show).toHaveBeenCalledTimes(2)
    })
  })

  it('starts the swap once, even when the menu and the banner both ask', async () => {
    const test = harness()

    test.checker.check({ interactive: false })
    await vi.waitFor(() => expect(test.notifyReady).toHaveBeenCalled())

    await Promise.all([test.checker.restart(), test.checker.restart()])

    expect(test.install).toHaveBeenCalledOnce()
  })

  it('allows a retry when the installer fails to start', async () => {
    const test = harness()

    test.checker.check({ interactive: false })
    await vi.waitFor(() => expect(test.notifyReady).toHaveBeenCalled())

    test.install.mockImplementationOnce(() => {
      throw new Error('the replacement script could not be written')
    })

    await expect(test.checker.restart()).rejects.toThrow(
      'the replacement script could not be written'
    )

    await test.checker.restart()

    expect(test.install).toHaveBeenCalledTimes(2)
  })

  it('does not download the update again when a second check arrives while one is staged', async () => {
    const test = harness()

    test.checker.check({ interactive: false })
    await vi.waitFor(() => expect(test.notifyReady).toHaveBeenCalled())

    test.checker.check({ interactive: false })

    await vi.waitFor(() => expect(test.show).not.toHaveBeenCalled())
    expect(test.fetchManifest).toHaveBeenCalledOnce()
    expect(test.download).toHaveBeenCalledOnce()
  })

  it('explains a non-writable install instead of failing silently', async () => {
    const test = harness({
      eligibility: {
        eligible: false,
        reason: 'read-only',
        detail: 'Move Duty Tracker.app to ~/Applications'
      }
    })

    test.checker.check({ interactive: true })

    await vi.waitFor(() => expect(test.show).toHaveBeenCalled())
    expect(test.show).toHaveBeenCalledWith(
      expect.objectContaining({ detail: 'Move Duty Tracker.app to ~/Applications' })
    )
    expect(test.fetchManifest).not.toHaveBeenCalled()
  })

  it('stays quiet about an ineligible install in the background', async () => {
    const test = harness({
      eligibility: { eligible: false, reason: 'development', detail: 'development build' }
    })

    test.checker.check({ interactive: false })

    await vi.waitFor(() => expect(test.fetchManifest).not.toHaveBeenCalled())
    expect(test.show).not.toHaveBeenCalled()
  })

  it('reports an unreachable update source when the user asked, and never installs', async () => {
    const test = harness()
    test.fetchManifest.mockRejectedValue(new Error('getaddrinfo ENOTFOUND'))

    test.checker.check({ interactive: true })

    await vi.waitFor(() =>
      expect(test.show).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Check for Updates',
          message: 'Duty Tracker could not check for updates'
        })
      )
    )
    expect(test.install).not.toHaveBeenCalled()
  })

  it('reports a discarded update when the user asked, and never installs', async () => {
    const stranger = generateKeyPairSync('ed25519')
    const forged = manifest()
    const strangerSignature = sign(
      null,
      signingPayload(forged),
      stranger.privateKey
    ).toString('base64')
    const test = harness({ manifest: { ...forged, signature: strangerSignature } })

    test.checker.check({ interactive: true })

    await vi.waitFor(() =>
      expect(test.show).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Update discarded' })
      )
    )
    expect(test.stage).not.toHaveBeenCalled()
    expect(test.notifyReady).not.toHaveBeenCalled()
  })

  it('tells an interactive user that a downgrade was refused', async () => {
    const test = harness({ manifest: manifest({ version: '0.9.0' }) })

    test.checker.check({ interactive: true })

    await vi.waitFor(() =>
      expect(test.show).toHaveBeenCalledWith(
        expect.objectContaining({ detail: expect.stringContaining('will not downgrade') })
      )
    )
  })

  it('answers the running version and, once staged, the version waiting', async () => {
    const test = harness()

    expect(test.checker.status()).toEqual({
      version: '1.0.0',
      staged: null,
      dismissed: false,
      enabled: true
    })

    await test.checker.check({ interactive: false })

    // The pane says `1.1.0 is ready` from this, even when it never saw the notification.
    expect(test.checker.status()).toEqual({
      version: '1.0.0',
      staged: '1.1.0',
      dismissed: false,
      enabled: true
    })
  })

  it('installs a staged update on quit, exactly once, without asking again', async () => {
    const test = harness()

    await test.checker.check({ interactive: false })
    test.checker.dispose()
    test.checker.dispose()

    expect(test.beginInstallOnDispose).toHaveBeenCalledOnce()
    expect(test.beginInstallOnDispose).toHaveBeenCalledWith('/tmp/staged/Duty Tracker.app')
    expect(test.install).not.toHaveBeenCalled()
  })

  it('records a dismissal in main, and the quit install happens anyway', async () => {
    const test = harness()

    await test.checker.check({ interactive: false })
    test.checker.dismiss()

    expect(test.onDismiss).toHaveBeenCalledWith('1.1.0')
    expect(test.checker.status()).toEqual({
      version: '1.0.0',
      staged: '1.1.0',
      dismissed: true,
      enabled: true
    })

    test.checker.dispose()

    expect(test.beginInstallOnDispose).toHaveBeenCalledOnce()
  })

  it('does not check while automatic updates are off, and says so when asked', async () => {
    const test = harness({ enabled: false })

    await expect(test.checker.check({ interactive: false })).resolves.toEqual({
      kind: 'failed',
      message: 'Automatic updates are off.'
    })
    expect(test.fetchManifest).not.toHaveBeenCalled()
    expect(test.show).not.toHaveBeenCalled()

    await test.checker.check({ interactive: true })

    expect(test.show).toHaveBeenCalledWith(
      expect.objectContaining({ detail: expect.stringContaining('Automatic updates are off') })
    )
    expect(test.fetchManifest).not.toHaveBeenCalled()
  })

  it('keeps a staged update from installing on quit while off, though an explicit restart still does', async () => {
    const test = harness()

    await test.checker.check({ interactive: false })
    test.checker.setEnabled(false)

    expect(test.checker.status().enabled).toBe(false)

    test.checker.dispose()

    expect(test.beginInstallOnDispose).not.toHaveBeenCalled()

    await test.checker.restart()

    expect(test.install).toHaveBeenCalledWith('/tmp/staged/Duty Tracker.app')
  })

  it('offers a restored pending update after rechecking the manifest, without downloading it again', async () => {
    const test = harness({ staged: { version: '1.1.0', bundle: '/tmp/pending/Duty Tracker.app' } })

    await expect(test.checker.check({ interactive: false })).resolves.toEqual({
      kind: 'ready',
      version: '1.1.0',
      bundle: '/tmp/pending/Duty Tracker.app'
    })

    // One manifest fetch for the recheck; the archive is already on disk.
    expect(test.fetchManifest).toHaveBeenCalledOnce()
    expect(test.download).not.toHaveBeenCalled()
    expect(test.stage).not.toHaveBeenCalled()
    expect(test.notifyReady).toHaveBeenCalledWith('1.1.0')
    expect(test.onStagedCleared).not.toHaveBeenCalled()
  })

  it('drops a restored pending update a newer release supersedes, and downloads that instead', async () => {
    const test = harness({
      staged: { version: '1.1.0', bundle: '/tmp/pending/Duty Tracker.app' },
      manifest: manifest({ version: '1.2.0' })
    })

    test.checker.dismiss()
    await test.checker.check({ interactive: false })

    expect(test.onStagedCleared).toHaveBeenCalledOnce()
    expect(test.onStagedCleared).toHaveBeenCalledWith('1.1.0')
    expect(test.download).toHaveBeenCalledOnce()
    // The dismissal named the old version; the new staged one starts un-dismissed.
    expect(test.checker.status()).toEqual({
      version: '1.0.0',
      staged: '1.2.0',
      dismissed: false,
      enabled: true
    })
  })

  it('keeps a restored pending update when the recheck cannot reach the manifest', async () => {
    const test = harness({ staged: { version: '1.1.0', bundle: '/tmp/pending/Duty Tracker.app' } })

    test.fetchManifest.mockRejectedValue(new Error('getaddrinfo ENOTFOUND'))

    await test.checker.check({ interactive: false })

    expect(test.checker.status().staged).toBe('1.1.0')
    expect(test.download).not.toHaveBeenCalled()
    expect(test.onStagedCleared).not.toHaveBeenCalled()
  })

  it('waits for the recheck before a restored bundle can be restarted into, and stands down on quit meanwhile', async () => {
    const test = harness({ staged: { version: '1.1.0', bundle: '/tmp/pending/Duty Tracker.app' } })
    let release: (() => void) | undefined

    test.fetchManifest.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = () => resolve(manifest())
        })
    )

    const restarting = test.checker.restart()

    await Promise.resolve()
    expect(test.install).not.toHaveBeenCalled()

    // Quitting mid-recheck installs nothing: the pending update stays cached for the next launch.
    test.checker.dispose()
    expect(test.beginInstallOnDispose).not.toHaveBeenCalled()

    release?.()
    await restarting

    expect(test.install).toHaveBeenCalledWith('/tmp/pending/Duty Tracker.app')
  })

  it('does not restart into a restored bundle the recheck discards', async () => {
    const test = harness({
      staged: { version: '1.1.0', bundle: '/tmp/pending/Duty Tracker.app' },
      manifest: manifest({ version: '1.2.0' })
    })

    await test.checker.restart()

    expect(test.install).not.toHaveBeenCalled()
    expect(test.onStagedCleared).toHaveBeenCalledOnce()
    expect(test.checker.status().staged).toBeNull()
  })

  it('rebuilds a restored bundle from its archive before offering it', async () => {
    const test = harness({ staged: { version: '1.1.0', bundle: '/tmp/pending/old/Duty Tracker.app' } })

    test.restorePending.mockResolvedValue({
      version: '1.1.0',
      bundle: '/tmp/pending/rebuilt/Duty Tracker.app'
    })

    await test.checker.check({ interactive: false })
    await test.checker.restart()

    expect(test.restorePending).toHaveBeenCalledOnce()
    expect(test.install).toHaveBeenCalledWith('/tmp/pending/rebuilt/Duty Tracker.app')
  })

  it('drops a restored update whose bundle cannot be rebuilt, and checks afresh', async () => {
    const test = harness({ staged: { version: '1.1.0', bundle: '/tmp/pending/Duty Tracker.app' } })

    test.restorePending.mockResolvedValue(null)

    await test.checker.check({ interactive: false })

    expect(test.onStagedCleared).toHaveBeenCalledWith('1.1.0')
    expect(test.stage).toHaveBeenCalledOnce()
    expect(test.checker.status().staged).toBe('1.1.0')
  })

  it('does not download an update turned off while its manifest was in flight', async () => {
    const test = harness()
    let release: (() => void) | undefined

    test.fetchManifest.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = () => resolve(manifest())
        })
    )

    const checking = test.checker.check({ interactive: false })

    test.checker.setEnabled(false)
    release?.()

    await expect(checking).resolves.toEqual({ kind: 'failed', message: 'Automatic updates are off.' })
    expect(test.download).not.toHaveBeenCalled()
    expect(test.notifyReady).not.toHaveBeenCalled()
    expect(test.checker.status().staged).toBeNull()
  })

  it('discards a bundle staged by a check that was turned off mid-download', async () => {
    const test = harness()
    let release: (() => void) | undefined

    test.download.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = () => resolve(ARCHIVE)
        })
    )

    const checking = test.checker.check({ interactive: false })

    await vi.waitFor(() => expect(test.download).toHaveBeenCalledOnce())
    test.checker.setEnabled(false)
    release?.()

    await expect(checking).resolves.toEqual({ kind: 'failed', message: 'Automatic updates are off.' })
    expect(test.onStagedCleared).toHaveBeenCalledWith('1.1.0')
    expect(test.notifyReady).not.toHaveBeenCalled()
    expect(test.checker.status().staged).toBeNull()
  })

  it('answers a quiet check with its outcome, so a caller can print it', async () => {
    const test = harness({ manifest: manifest({ version: '1.0.0' }) })

    await expect(test.checker.check({ interactive: false })).resolves.toEqual({
      kind: 'up-to-date',
      version: '1.0.0'
    })
    expect(test.show).not.toHaveBeenCalled()
  })

  it('checks on launch and every 4 hours, and stops when disposed', async () => {
    expect(UPDATE_CHECK_INTERVAL_MS).toBe(4 * 60 * 60 * 1000)

    const test = harness({ manifest: manifest({ version: '1.0.0' }) })

    test.checker.start()

    await vi.waitFor(() => expect(test.fetchManifest).toHaveBeenCalledOnce())
    expect(test.schedule).toHaveBeenCalledWith(expect.any(Function), UPDATE_CHECK_INTERVAL_MS)

    const scheduled = test.schedule.mock.calls[0]?.[0] as () => void

    // Poll the scheduled callback rather than sleeping: a check already in flight is shared by
    // design, so the first attempts may not reach the source until the launch check has finished.
    await vi.waitFor(() => {
      scheduled()
      expect(test.fetchManifest).toHaveBeenCalledTimes(2)
    })

    test.checker.dispose()

    expect(test.unschedule).toHaveBeenCalled()
  })

  it('reports an update that could not be prepared when staging fails', async () => {
    const test = harness()

    test.stage.mockRejectedValue(new Error('ditto could not unpack the archive'))

    await test.checker.check({ interactive: true })

    expect(test.show).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Update could not be prepared',
        type: 'error',
        detail: 'ditto could not unpack the archive'
      })
    )
    expect(test.log).toHaveBeenCalledWith(
      '[updates] update discarded: ditto could not unpack the archive'
    )
    expect(test.notifyReady).not.toHaveBeenCalled()
  })

  it('turns an unexpected failure into a failed outcome instead of throwing', async () => {
    const test = harness()

    test.notifyReady.mockImplementation(() => {
      throw new Error('window is gone')
    })

    await expect(test.checker.check({ interactive: false })).resolves.toEqual({
      kind: 'failed',
      message: 'The update check failed unexpectedly.'
    })
    expect(test.log).toHaveBeenCalledWith(
      '[updates] the update check failed unexpectedly',
      expect.any(Error)
    )
  })

  it('logs a launch check that fails unexpectedly instead of rejecting', async () => {
    const test = harness()

    test.notifyReady.mockImplementation(() => {
      throw new Error('window is gone')
    })

    test.checker.start()

    await vi.waitFor(() =>
      expect(test.log).toHaveBeenCalledWith(
        '[updates] the launch check failed unexpectedly',
        expect.any(Error)
      )
    )

    test.checker.dispose()
  })

  it('logs a scheduled check that fails unexpectedly', async () => {
    const test = harness({ manifest: manifest({ version: '1.0.0' }) })
    let fetches = 0

    test.fetchManifest.mockImplementation(async () =>
      ++fetches === 1 ? manifest({ version: '1.0.0' }) : manifest()
    )
    test.notifyReady.mockImplementation(() => {
      throw new Error('window is gone')
    })

    test.checker.start()

    const scheduled = test.schedule.mock.calls[0]?.[0] as () => void

    // Poll the scheduled callback: attempts while the (quiet, up-to-date) launch check is still in
    // flight share it, so only a later attempt reaches the source, stages the update and fails
    // telling the window.
    await vi.waitFor(() => {
      scheduled()
      expect(test.log).toHaveBeenCalledWith(
        '[updates] the scheduled check failed unexpectedly',
        expect.any(Error)
      )
    })

    test.checker.dispose()
  })

  it('starts once however often it is asked, and disposing twice is harmless', async () => {
    const test = harness({ manifest: manifest({ version: '1.0.0' }) })

    test.checker.start()
    test.checker.start()

    expect(test.schedule).toHaveBeenCalledOnce()

    await vi.waitFor(() => expect(test.fetchManifest).toHaveBeenCalledOnce())

    test.checker.dispose()
    test.checker.dispose()

    expect(test.unschedule).toHaveBeenCalledOnce()
  })

  it('restart() before anything is staged does nothing', async () => {
    const test = harness()

    await test.checker.restart()

    expect(test.install).not.toHaveBeenCalled()
  })

  it('falls back to the real timer, logger and trusted key when the caller supplies none', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    vi.useFakeTimers()

    try {
      const source = {
        fetchManifest: async () => {
          throw new Error('offline')
        },
        download: async () => ARCHIVE
      }
      const base = {
        currentVersion: '1.0.0',
        source,
        stage: async () => '/tmp/staged/Duty Tracker.app',
        notifyReady: vi.fn(),
        install: vi.fn(),
        showMessageBox: async () => ({ response: 1, checkboxChecked: false })
      }
      const checker = createUpdateChecker({ ...base, eligibility: { eligible: true } })

      checker.start()

      for (let attempt = 0; attempt < 50; attempt++) {
        await Promise.resolve()
      }

      expect(warn).toHaveBeenCalledWith('[updates] the update source could not be reached', 'offline')

      checker.dispose()

      const unseated = createUpdateChecker({
        ...base,
        eligibility: { eligible: false, reason: 'development', detail: 'development build' }
      })

      await unseated.check({ interactive: false })

      expect(warn).toHaveBeenCalledWith('[updates] self-update is unavailable: development', '')
    } finally {
      vi.useRealTimers()
      warn.mockRestore()
    }
  })
})

describe('update eligibility', () => {
  const writable = () => true
  const readOnly = () => false

  it('is unavailable in a development build, where there is no bundle to replace', () => {
    const result = updateEligibility({
      isPackaged: false,
      platform: 'darwin',
      bundlePath: '/Applications/Duty Tracker.app',
      canWrite: writable
    })

    expect(result).toMatchObject({ eligible: false, reason: 'development' })
  })

  it('is unavailable on a platform the updater does not handle yet', () => {
    const result = updateEligibility({
      isPackaged: true,
      platform: 'win32',
      bundlePath: 'C:\\Applications\\Duty Tracker',
      canWrite: writable
    })

    expect(result).toMatchObject({ eligible: false, reason: 'unsupported-platform' })
  })

  it('names the folder and the fix when the install location is read-only', () => {
    const result = updateEligibility({
      isPackaged: true,
      platform: 'darwin',
      bundlePath: '/Applications/Duty Tracker.app',
      canWrite: readOnly
    })

    expect(result).toMatchObject({ eligible: false, reason: 'read-only' })

    if (!result.eligible) {
      expect(result.detail).toContain('/Applications')
      expect(result.detail).toContain('~/Applications')
    }
  })

  it('is eligible when the bundle sits in a folder the account owns', () => {
    expect(
      updateEligibility({
        isPackaged: true,
        platform: 'darwin',
        bundlePath: '/Users/someone/Applications/Duty Tracker.app',
        canWrite: writable
      })
    ).toEqual({ eligible: true })
  })

  it('finds the .app around the executable macOS launches', () => {
    expect(
      bundlePathFromExecutable(
        '/Users/someone/Applications/Duty Tracker.app/Contents/MacOS/Duty Tracker'
      )
    ).toBe('/Users/someone/Applications/Duty Tracker.app')
  })
})

describe('the production wiring', () => {
  // The factory reads the real platform, so pin it to the one the updater handles; CI is Linux.
  const realPlatform = process.platform
  // The fake app answers '/tmp' for appData, so the pending cache resolves beside it.
  const pendingDirectory = '/Caches/com.marcelorodrigo.dutytracker/updater/pending'
  const stagedBundle = `${pendingDirectory}/unpacked/Duty Tracker.app`

  function serveSignedUpdate(): void {
    updateFetch.mockImplementation(async (url: string) =>
      url === MANIFEST_URL
        ? new Response(JSON.stringify(manifest()))
        : new Response(ARCHIVE, {
            headers: { 'content-length': String(ARCHIVE.byteLength) }
          })
    )
  }

  beforeEach(() => {
    vi.clearAllMocks()
    app.isPackaged = true
    Object.defineProperty(process, 'platform', { value: 'darwin' })
    accessSync.mockImplementation(() => undefined)
    existsSync.mockImplementation(() => false)
    readFileSync.mockImplementation(() => {
      throw new Error('ENOENT')
    })
    writeFileSync.mockImplementation(() => undefined)
    updateFetch.mockImplementation(async () => new Response('{}', { status: 404 }))
    vi.stubGlobal('fetch', updateFetch)
  })

  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: realPlatform })
    app.isPackaged = true
    vi.unstubAllGlobals()
  })

  it('stages a verified update into the pending cache, records its manifest, and installs it on quit', async () => {
    serveSignedUpdate()
    const notifyReady = vi.fn()
    const checker = createPlatformUpdateChecker({ notifyReady })

    await checker.check({ interactive: false })

    expect(notifyReady).toHaveBeenCalledWith('1.1.0')
    expect(updateFetch.mock.calls.map((call) => String(call[0]))).toEqual([
      MANIFEST_URL,
      'https://example.test/app.zip'
    ])
    expect(mkdtempSync).not.toHaveBeenCalled()
    expect(stageUpdateArchive).toHaveBeenCalledOnce()
    expect(Buffer.from(stageUpdateArchive.mock.calls[0]?.[0] as Uint8Array)).toEqual(ARCHIVE)
    expect(stageUpdateArchive.mock.calls[0]?.[1]).toBe(pendingDirectory)
    expect(writeFileSync).toHaveBeenCalledWith(
      `${pendingDirectory}/pending.json`,
      expect.stringContaining('"version":"1.1.0"')
    )
    expect(checker.status()).toEqual({
      version: '1.0.0',
      staged: '1.1.0',
      dismissed: false,
      enabled: true
    })

    const removals = rmSync.mock.calls.length
    checker.dispose()

    // Quitting hands the bundle to the detached script without quitting twice, and the pending
    // cache is the script's to remove, not dispose's.
    const scriptPath = join(tmpdir(), `duty-tracker-update-${String(process.pid)}.sh`)

    expect(writeReplacementScript).toHaveBeenCalledWith(scriptPath, {
      pid: process.pid,
      stagedBundle,
      targetBundle: '/Applications/Duty Tracker.app',
      pendingDirectory
    })
    expect(spawn).toHaveBeenCalledWith('/bin/sh', [scriptPath], {
      detached: true,
      stdio: 'ignore'
    })
    expect(app.quit).not.toHaveBeenCalled()
    expect(rmSync.mock.calls).toHaveLength(removals)
  })

  it('restores a pending update staged by an earlier launch without downloading it again', async () => {
    serveSignedUpdate()
    existsSync.mockImplementation((path) => String(path).endsWith('pending.json'))
    readFileSync.mockImplementation((path) =>
      String(path).endsWith('pending.json') ? Buffer.from(JSON.stringify(manifest())) : ARCHIVE
    )
    const notifyReady = vi.fn()
    const checker = createPlatformUpdateChecker({ notifyReady })

    expect(checker.status()).toEqual({
      version: '1.0.0',
      staged: '1.1.0',
      dismissed: false,
      enabled: true
    })

    await checker.check({ interactive: false })

    // The launch recheck fetches the manifest alone; the archive on disk is reused.
    expect(updateFetch.mock.calls.map((call) => String(call[0]))).toEqual([MANIFEST_URL])
    expect(stageUpdateArchive).not.toHaveBeenCalled()
    expect(notifyReady).toHaveBeenCalledWith('1.1.0')
  })

  it('writes the swap script, starts it detached and only then quits, keeping the staging directory for the script', async () => {
    serveSignedUpdate()
    const checker = createPlatformUpdateChecker({ notifyReady: vi.fn() })

    await checker.check({ interactive: false })
    await checker.restart()

    const scriptPath = join(tmpdir(), `duty-tracker-update-${String(process.pid)}.sh`)

    expect(writeReplacementScript).toHaveBeenCalledWith(scriptPath, {
      pid: process.pid,
      stagedBundle,
      targetBundle: '/Applications/Duty Tracker.app',
      pendingDirectory
    })
    expect(spawn).toHaveBeenCalledWith('/bin/sh', [scriptPath], {
      detached: true,
      stdio: 'ignore'
    })
    expect(spawnedChild.unref).toHaveBeenCalledOnce()
    expect(app.quit).toHaveBeenCalledOnce()

    const writeOrder = writeReplacementScript.mock.invocationCallOrder[0]!
    const spawnOrder = spawn.mock.invocationCallOrder[0]!
    const quitOrder = app.quit.mock.invocationCallOrder[0]!

    expect(writeOrder).toBeLessThan(spawnOrder)
    expect(spawnOrder).toBeLessThan(quitOrder)

    checker.dispose()

    // The swap already began: dispose must not start a second one, and the pending cache is the
    // detached script's to remove.
    expect(writeReplacementScript).toHaveBeenCalledOnce()
    expect(spawn).toHaveBeenCalledOnce()
  })

  it('neither spawns nor quits when the swap script cannot be written, and the quit retry starts the swap instead', async () => {
    serveSignedUpdate()
    const checker = createPlatformUpdateChecker({ notifyReady: vi.fn() })

    await checker.check({ interactive: false })

    writeReplacementScript.mockImplementationOnce(() => {
      throw new Error('disk full')
    })

    await expect(checker.restart()).rejects.toThrow('disk full')
    expect(spawn).not.toHaveBeenCalled()
    expect(app.quit).not.toHaveBeenCalled()

    // The pending update survived the failed restart; quitting retries the handoff, and this
    // time the script is written and spawned — still without a second quit.
    checker.dispose()

    expect(spawn).toHaveBeenCalledOnce()
    expect(app.quit).not.toHaveBeenCalled()
    expect(checker.status().staged).toBe('1.1.0')
  })

  it('probes the bundle folder for writability and explains a read-only install instead of fetching', async () => {
    accessSync.mockImplementationOnce(() => {
      throw new Error('EPERM')
    })
    const checker = createPlatformUpdateChecker({ notifyReady: vi.fn() })

    await checker.check({ interactive: true })

    expect(accessSync).toHaveBeenCalledWith('/Applications', expect.any(Number))
    expect(showMessageBox).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Check for Updates',
        detail: expect.stringContaining('/Applications')
      })
    )
    expect(showMessageBox).toHaveBeenCalledWith(
      expect.objectContaining({ detail: expect.stringContaining('~/Applications') })
    )
    expect(updateFetch).not.toHaveBeenCalled()
  })

  it('does not probe or fetch in a development build', async () => {
    app.isPackaged = false
    const checker = createPlatformUpdateChecker({ notifyReady: vi.fn() })

    await checker.check({ interactive: true })

    expect(showMessageBox).toHaveBeenCalledWith(
      expect.objectContaining({ detail: expect.stringContaining('development build') })
    )
    expect(accessSync).not.toHaveBeenCalled()
    expect(updateFetch).not.toHaveBeenCalled()
  })
})
