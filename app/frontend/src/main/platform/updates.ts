import { app, dialog } from 'electron'
import type { MessageBoxOptions, MessageBoxReturnValue } from 'electron'
import { spawn } from 'node:child_process'
import { accessSync, constants } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createGitHubUpdateSource, MANIFEST_URL } from '../gateway/update'
import {
  checkForUpdate,
  recheckPendingUpdate,
  type StageUpdate,
  type UpdateOutcome,
  type UpdateSource
} from '../updater/check'
import { stageUpdateArchive, writeReplacementScript } from '../updater/install'
import {
  discardPendingUpdate,
  readPendingUpdate,
  refreshPendingBundle,
  writePendingUpdate
} from '../updater/pending'
import { UPDATE_PUBLIC_KEY } from '../updater/public-key'
import type { UpdateService } from '../updater/service'

/**
 * The self-updater (#507): a signed `latest.json`, an archive checked against it, and a bundle swap
 * that survives macOS's signature rules.
 *
 * The decisions live in `updater/` and are tested without Electron; this file is the part that can
 * only exist in the app — the running version, the install location, dialogs, and the detached
 * script that finishes after the app quits. The application menu and the tray keep calling
 * `check()`, exactly as they did when this was a placeholder.
 */

/** Four hours; the launch check is the other half. */
export const UPDATE_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000

export type Eligibility =
  | { readonly eligible: true }
  | {
      readonly eligible: false
      readonly reason: 'development' | 'unsupported-platform' | 'read-only'
      readonly detail: string
    }

/** The `.app` an executable lives inside (`…/Foo.app/Contents/MacOS/Foo` → `…/Foo.app`). */
export function bundlePathFromExecutable(executable: string): string {
  return resolve(executable, '..', '..', '..')
}

/**
 * Whether this build may replace itself, and the sentence a user gets when it may not. The install
 * location's *parent* is what must be writable: replacing a bundle is a directory entry change.
 */
export function updateEligibility(input: {
  isPackaged: boolean
  platform: NodeJS.Platform
  bundlePath: string
  canWrite: (directory: string) => boolean
}): Eligibility {
  if (!input.isPackaged) {
    return {
      eligible: false,
      reason: 'development',
      detail:
        'This is a development build of Duty Tracker, so it does not replace itself. Install a released build to receive updates.'
    }
  }

  if (input.platform !== 'darwin') {
    return {
      eligible: false,
      reason: 'unsupported-platform',
      detail:
        'Self-updates are not available on this platform yet. Download the latest release from the project’s GitHub Releases page.'
    }
  }

  const folder = dirname(input.bundlePath)

  if (!input.canWrite(folder)) {
    return {
      eligible: false,
      reason: 'read-only',
      detail: `Duty Tracker is installed in ${folder}, which your account cannot write to. Move Duty Tracker.app to ~/Applications (or another folder you own) and it will be able to update itself.`
    }
  }

  return { eligible: true }
}

/** Everything `createUpdateChecker` cannot supply itself; the platform factory fills it in. */
export interface UpdateCheckerOptions {
  currentVersion: string
  eligibility: Eligibility
  source: UpdateSource
  /** The trust anchor; production uses the one compiled into the binary, a test its own pair. */
  publicKey?: string
  stage: StageUpdate
  /** Tell the window an update is ready; the banner's "Restart to update" then calls `restart()`. */
  notifyReady(version: string): void
  /** Write the swap script, start it detached, and quit; the script relaunches the new bundle. */
  install(stagedBundle: string): void
  /**
   * A bundle staged by an earlier launch and restored from the pending cache. Rechecked against
   * the published manifest before it is offered or installed on quit.
   */
  staged?: StagedUpdate | null
  /** Whether automatic updates are on: off means no checks, no downloads and no install on quit. */
  enabled?: boolean
  /** Begin the swap without quitting — the dispose path. Throws when the swap cannot start. */
  beginInstallOnDispose?(stagedBundle: string): void
  /**
   * A restored pending update was dropped as superseded, stale or unrestorable; its cache can
   * go, and the version names whose notice any open window should forget.
   */
  onStagedCleared?(version: string): void
  /**
   * Rebuilds the restored bundle from its verified archive before the recheck judges it; answers
   * null when nothing restorable remains, which drops the pending update like a discard.
   */
  restorePending?(): Promise<StagedUpdate | null>
  /** This launch dismissed the staged version; the window must not replay its notice. */
  onDismiss?(version: string): void
  showMessageBox(options: MessageBoxOptions): Promise<MessageBoxReturnValue>
  intervalMs?: number
  setInterval?: (callback: () => void, milliseconds: number) => ReturnType<typeof setInterval>
  clearInterval?: (handle: ReturnType<typeof setInterval>) => void
  log?: (message: string, error?: unknown) => void
}

interface StagedUpdate {
  readonly version: string
  readonly bundle: string
}

/**
 * The service the app composes. A check already in flight is shared, not duplicated: launch and a
 * menu click a second apart must not download the archive twice.
 */
export function createUpdateChecker(options: UpdateCheckerOptions): UpdateService {
  const intervalMs = options.intervalMs ?? UPDATE_CHECK_INTERVAL_MS
  const schedule = options.setInterval ?? ((callback, ms) => setInterval(callback, ms))
  const unschedule = options.clearInterval ?? ((handle) => clearInterval(handle))
  const log = options.log ?? ((message, error) => console.warn(message, error ?? ''))

  let staged: StagedUpdate | null = options.staged ?? null
  // A restored bundle is rechecked against the published manifest once, at the first check:
  // superseded or yanked, it is dropped and the fresh check below takes over. Until that verdict
  // lands the bundle is not installable — `restored` stays set and every install path waits on
  // (or, on quit, stands down for) the shared recheck promise.
  let restored = staged !== null
  let pendingRecheck: Promise<void> | null = null
  let announced = false
  let dismissedVersion: string | null = null
  let enabled = options.enabled ?? true
  // Bumped by every setEnabled: a check that started under the old setting compares its ticket
  // on return and discards its result instead of announcing against the user's new choice.
  let generation = 0
  let running: Promise<UpdateOutcome> | null = null
  let timer: ReturnType<typeof setInterval> | null = null
  // One restart dialog at a time: the launch check and a menu click while it is open share it.
  let restartOffer: Promise<void> | null = null
  // The swap is handed off once; a second Restart (banner and menu, or a double click) must not
  // start a second installer after the first has already begun.
  let installing = false

  /** The one answer while automatic updates are off; asked for, it explains the switch. */
  async function whileOff(interactive: boolean): Promise<UpdateOutcome> {
    if (interactive) {
      await options.showMessageBox({
        type: 'info',
        title: 'Check for Updates',
        message: `Duty Tracker ${options.currentVersion}`,
        detail:
          'Automatic updates are off. Turn them back on in Settings → Data to check for updates.'
      })
    } else {
      log('[updates] automatic updates are off')
    }

    return { kind: 'failed', message: 'Automatic updates are off.' }
  }

  /**
   * The switch moved while a check was in flight: a bundle that got staged anyway is cleared
   * again, and nothing is announced — off was asked for, and off it stays.
   */
  function discardIfSwitchMoved(outcome: UpdateOutcome, runGeneration: number): boolean {
    if (generation === runGeneration) {
      return false
    }

    if (outcome.kind === 'ready') {
      options.onStagedCleared?.(outcome.version)
    }

    log('[updates] automatic updates changed during the check; its result was discarded')

    return true
  }

  async function run(interactive: boolean): Promise<UpdateOutcome> {
    const runGeneration = generation

    if (!enabled) {
      return whileOff(interactive)
    }

    await recheckRestored()

    if (!enabled) {
      return whileOff(false)
    }

    if (staged !== null) {
      if (!announced) {
        announced = true
        options.notifyReady(staged.version)
      }

      if (interactive) {
        await offerRestart(staged.version)
      }

      return { kind: 'ready', version: staged.version, bundle: staged.bundle }
    }

    if (!options.eligibility.eligible) {
      if (interactive) {
        await options.showMessageBox({
          type: 'info',
          title: 'Check for Updates',
          message: `Duty Tracker ${options.currentVersion}`,
          detail: options.eligibility.detail
        })
      } else {
        log(`[updates] self-update is unavailable: ${options.eligibility.reason}`)
      }

      return { kind: 'failed', message: options.eligibility.detail }
    }

    const outcome = await startCheck(runGeneration)

    if (discardIfSwitchMoved(outcome, runGeneration)) {
      return { kind: 'failed', message: 'Automatic updates are off.' }
    }

    await reportOutcome(outcome, interactive)

    return outcome
  }

  function startCheck(runGeneration: number): Promise<UpdateOutcome> {
    running ??= checkForUpdate({
      currentVersion: options.currentVersion,
      manifestUrl: MANIFEST_URL,
      publicKey: options.publicKey ?? UPDATE_PUBLIC_KEY,
      source: options.source,
      stage: options.stage,
      shouldDownload: () => enabled && generation === runGeneration
    }).finally(() => {
      running = null
    })

    return running
  }

  /** Records a staged update and tells the user what came of the check; silent unless asked. */
  async function reportOutcome(outcome: UpdateOutcome, interactive: boolean): Promise<void> {
    switch (outcome.kind) {
      case 'ready':
        staged = { version: outcome.version, bundle: outcome.bundle }
        announced = true
        options.notifyReady(outcome.version)

        if (interactive) {
          await offerRestart(outcome.version)
        }

        return
      case 'up-to-date':
        await say(
          interactive,
          `Duty Tracker ${outcome.version}`,
          'You are running the latest version.'
        )
        return
      case 'refused':
        await say(
          interactive,
          `Duty Tracker ${options.currentVersion}`,
          `The latest published release is ${outcome.version}, which is older than this build. Duty Tracker will not downgrade itself.`
        )
        return
      case 'offline':
        // The check failed, not the update: say so when someone asked, and stay quiet otherwise.
        log('[updates] the update source could not be reached', outcome.message)
        await say(
          interactive,
          'Duty Tracker could not check for updates',
          `${outcome.message}\n\nCheck your connection and try again.`,
          'warning'
        )
        return
      case 'invalid':
      case 'failed':
        // Verification failures are discarded rather than installed, and reported rather than
        // swallowed: a bad signature is exactly what the user needs to know about.
        log(`[updates] update discarded: ${outcome.message}`)
        await say(
          interactive,
          'Duty Tracker did not install the update',
          outcome.message,
          'error',
          outcome.kind === 'invalid' ? 'Update discarded' : 'Update could not be prepared'
        )
    }
  }

  async function say(
    interactive: boolean,
    message: string,
    detail: string,
    type: MessageBoxOptions['type'] = 'info',
    title = 'Check for Updates'
  ): Promise<void> {
    if (interactive) {
      await options.showMessageBox({ type, title, message, detail })
    }
  }

  async function offerRestart(version: string): Promise<void> {
    restartOffer ??= showRestartDialog(version).finally(() => {
      restartOffer = null
    })

    await restartOffer
  }

  async function showRestartDialog(version: string): Promise<void> {
    const answer = await options.showMessageBox({
      type: 'info',
      title: 'Update ready',
      message: `Duty Tracker ${version} is ready to install`,
      detail:
        'Restart Duty Tracker when you are ready — or simply quit, and this update installs then and there. Anything you have open stays open until then, so you can finish first.',
      buttons: ['Restart to update', 'Later'],
      // Later is the default and the cancel action: a stray Return or Escape must not quit an app
      // with a form half filled in.
      defaultId: 1,
      cancelId: 1
    })

    if (answer.response === 0) {
      await install()
    } else {
      // Later is a dismissal like the notice's own Dismiss: this launch stops showing the
      // update, in every window, and the quit install is untouched.
      recordDismissal(version)
    }
  }

  /** The one-shot recheck of a restored pending update, shared by every caller that arrives. */
  function recheckRestored(): Promise<void> {
    if (staged === null || !restored) {
      return Promise.resolve()
    }

    pendingRecheck ??= (async () => {
      try {
        // The bundle on disk is rebuilt from its verified archive before anything judges it:
        // the seed validated the archive, this replaces whatever a partial purge left unpacked.
        if (options.restorePending !== undefined) {
          const refreshed = await options.restorePending()

          if (refreshed === null) {
            dropStaged()

            return
          }

          staged = refreshed
        }

        const verdict = await recheckPendingUpdate({
          currentVersion: options.currentVersion,
          manifestUrl: MANIFEST_URL,
          publicKey: options.publicKey ?? UPDATE_PUBLIC_KEY,
          source: options.source,
          pendingVersion: staged?.version ?? ''
        })

        if (verdict === 'discard') {
          dropStaged()
        }
      } finally {
        restored = false
      }
    })()

    return pendingRecheck
  }

  /** Drops the staged update and tells the platform its cache (and any open notice) can go. */
  function dropStaged(): void {
    if (staged === null) {
      return
    }

    const { version } = staged

    staged = null
    dismissedVersion = null
    options.onStagedCleared?.(version)
  }

  function recordDismissal(version: string): void {
    if (staged?.version !== version) {
      return
    }

    dismissedVersion = version
    options.onDismiss?.(version)
  }

  async function install(): Promise<void> {
    // A restored bundle installs only once its recheck has kept it; a discard leaves nothing.
    await recheckRestored()

    if (staged === null || installing) {
      return
    }

    installing = true

    try {
      options.install(staged.bundle)
    } catch (error) {
      // The swap never started, so the staged bundle is still there and a retry is allowed.
      installing = false

      throw error
    }
  }

  /**
   * The quit half of the same handoff: a staged bundle installs as the app quits, unless a manual
   * restart already began the swap. While a restored bundle's recheck is still in flight the quit
   * stands down instead: the pending update stays cached and the next launch rechecks and installs
   * it on that quit. A swap that cannot start likewise leaves it in place — quitting must never
   * fail because the cache could not be handed off.
   */
  function installOnDispose(): void {
    if (
      staged === null ||
      restored ||
      installing ||
      !enabled ||
      options.beginInstallOnDispose === undefined
    ) {
      return
    }

    installing = true

    try {
      options.beginInstallOnDispose(staged.bundle)
    } catch (error) {
      installing = false
      log('[updates] the update could not be prepared for install on quit', error)
    }
  }

  return {
    check({ interactive = true } = {}) {
      return run(interactive).catch((error: unknown) => {
        log('[updates] the update check failed unexpectedly', error)

        return {
          kind: 'failed',
          message: 'The update check failed unexpectedly.'
        } satisfies UpdateOutcome
      })
    },

    status() {
      return {
        version: options.currentVersion,
        staged: staged?.version ?? null,
        dismissed: staged !== null && dismissedVersion === staged.version,
        enabled
      }
    },

    restart() {
      return install()
    },

    dismiss() {
      if (staged !== null) {
        recordDismissal(staged.version)
      }
    },

    setEnabled(next: boolean) {
      enabled = next
      generation += 1
    },

    start() {
      if (timer !== null) {
        return
      }

      void run(false).catch((error: unknown) => {
        log('[updates] the launch check failed unexpectedly', error)
      })

      timer = schedule(() => {
        void run(false).catch((error: unknown) => {
          log('[updates] the scheduled check failed unexpectedly', error)
        })
      }, intervalMs)

      // A timer must not be the reason the process stays alive after Quit.
      timer.unref()
    },

    dispose() {
      installOnDispose()

      if (timer !== null) {
        unschedule(timer)
        timer = null
      }
    }
  }
}

/**
 * The Caches subdirectory a staged update waits in. Caches is the directory for content the app
 * can regenerate — a downloaded update is exactly that: purgeable, excluded from backups, and
 * recovered by downloading again. The name is the bundle identifier (`electron-builder.json`'s
 * `appId`), the convention macOS expects under `~/Library/Caches`.
 */
export const UPDATE_CACHE_DIRECTORY = 'com.marcelorodrigo.dutytracker'

/**
 * The production wiring: version and paths from Electron, the GitHub source, `ditto` staging into
 * the pending cache, and the detached swap script. The window is told through `notifyReady`;
 * everything else is fixed here.
 *
 * A pending update restored at startup is seeded into the checker, which revalidates it against
 * the published manifest at the launch check. Quitting with automatic updates on hands the staged
 * bundle to the same script a manual restart uses; the script removes the pending cache when it
 * is done — success or failure — so nothing else runs after the app to clean it up.
 */
export function createPlatformUpdateChecker(options: {
  notifyReady(version: string): void
  onDismiss?(version: string): void
  onStagedCleared?(version: string): void
  enabled?: boolean
}): UpdateService {
  const executable = app.getPath('exe')
  const bundlePath = bundlePathFromExecutable(executable)
  const pid = process.pid
  const currentVersion = app.getVersion()
  const pendingDirectory = join(
    app.getPath('appData'),
    '..',
    'Caches',
    UPDATE_CACHE_DIRECTORY,
    'updater',
    'pending'
  )
  const eligibility = updateEligibility({
    isPackaged: app.isPackaged,
    platform: process.platform,
    bundlePath,
    canWrite: (directory) => {
      try {
        accessSync(directory, constants.W_OK)

        return true
      } catch {
        return false
      }
    }
  })
  const restored = eligibility.eligible
    ? readPendingUpdate(pendingDirectory, { currentVersion, publicKey: UPDATE_PUBLIC_KEY })
    : null

  const beginSwap = (stagedBundle: string): void => {
    const scriptPath = join(tmpdir(), `duty-tracker-update-${String(pid)}.sh`)

    // Preparation comes first: if the script cannot be written, nothing was spawned, so the
    // staged bundle stays pending for a retry on the next launch.
    writeReplacementScript(scriptPath, {
      pid,
      stagedBundle,
      targetBundle: bundlePath,
      pendingDirectory
    })

    const child = spawn('/bin/sh', [scriptPath], { detached: true, stdio: 'ignore' })

    child.unref()
  }

  return createUpdateChecker({
    currentVersion,
    eligibility,
    source: createGitHubUpdateSource(),
    stage: async (archive, manifest) => {
      // A previous partial staging is this stage's rubbish; the marker is rewritten only once
      // the new archive has unpacked, so a crash here leaves nothing restorable behind.
      discardPendingUpdate(pendingDirectory)

      const bundle = await stageUpdateArchive(archive, pendingDirectory)

      writePendingUpdate(pendingDirectory, manifest)

      return bundle
    },
    notifyReady: options.notifyReady,
    onDismiss: options.onDismiss,
    staged: restored,
    enabled: options.enabled,
    restorePending: () =>
      refreshPendingBundle(pendingDirectory, {
        currentVersion,
        publicKey: UPDATE_PUBLIC_KEY
      }),
    onStagedCleared: (version) => {
      discardPendingUpdate(pendingDirectory)
      options.onStagedCleared?.(version)
    },
    install: (stagedBundle) => {
      beginSwap(stagedBundle)
      app.quit()
    },
    beginInstallOnDispose: (stagedBundle) => {
      beginSwap(stagedBundle)
    },
    showMessageBox: (messageOptions) => dialog.showMessageBox(messageOptions)
  })
}
