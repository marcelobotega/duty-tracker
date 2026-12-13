import { app, dialog } from 'electron'
import type { MessageBoxOptions, MessageBoxReturnValue } from 'electron'
import { spawn } from 'node:child_process'
import { accessSync, constants, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createGitHubUpdateSource, MANIFEST_URL } from '../gateway/update'
import { checkForUpdate, type StageUpdate, type UpdateOutcome, type UpdateSource } from '../updater/check'
import { stageUpdateArchive, writeReplacementScript } from '../updater/install'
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

/** A day, as the ticket specifies; the launch check is the other half. */
export const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000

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

  let staged: StagedUpdate | null = null
  let running: Promise<UpdateOutcome> | null = null
  let timer: ReturnType<typeof setInterval> | null = null
  // One restart dialog at a time: the launch check and a menu click while it is open share it.
  let restartOffer: Promise<void> | null = null
  // The swap is handed off once; a second Restart (banner and menu, or a double click) must not
  // start a second installer after the first has already begun.
  let installing = false

  async function run(interactive: boolean): Promise<UpdateOutcome> {
    if (staged !== null) {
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

    const outcome = await startCheck()

    await reportOutcome(outcome, interactive)

    return outcome
  }

  function startCheck(): Promise<UpdateOutcome> {
    running ??= checkForUpdate({
      currentVersion: options.currentVersion,
      manifestUrl: MANIFEST_URL,
      publicKey: options.publicKey ?? UPDATE_PUBLIC_KEY,
      source: options.source,
      stage: options.stage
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
        'Restart Duty Tracker when you are ready. Anything you have open stays open until then, so you can finish first.',
      buttons: ['Restart to update', 'Later'],
      // Later is the default and the cancel action: a stray Return or Escape must not quit an app
      // with a form half filled in.
      defaultId: 1,
      cancelId: 1
    })

    if (answer.response === 0) {
      install()
    }
  }

  function install(): void {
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
      return { version: options.currentVersion, staged: staged?.version ?? null }
    },

    restart() {
      install()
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
      if (timer !== null) {
        unschedule(timer)
        timer = null
      }
    }
  }
}

/**
 * The production wiring: version and paths from Electron, the GitHub source, `ditto` staging, and the
 * detached swap script. The window is told through `notifyReady`; everything else is fixed here.
 */
export function createPlatformUpdateChecker(options: { notifyReady(version: string): void }): UpdateService {
  const executable = app.getPath('exe')
  const bundlePath = bundlePathFromExecutable(executable)
  const pid = process.pid
  const stagingDirectories: string[] = []
  let applying = false

  const service = createUpdateChecker({
    currentVersion: app.getVersion(),
    eligibility: updateEligibility({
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
    }),
    source: createGitHubUpdateSource(),
    stage: async (archive) => {
      const staging = mkdtempSync(join(tmpdir(), 'duty-tracker-update-'))

      stagingDirectories.push(staging)

      return stageUpdateArchive(archive, staging)
    },
    notifyReady: options.notifyReady,
    install: (stagedBundle) => {
      const scriptPath = join(tmpdir(), `duty-tracker-update-${String(pid)}.sh`)

      // Preparation comes first: if the script cannot be written, nothing is applying, so the
      // staged bundle stays for a retry and an ordinary quit still removes it.
      writeReplacementScript(scriptPath, { pid, stagedBundle, targetBundle: bundlePath })

      const child = spawn('/bin/sh', [scriptPath], { detached: true, stdio: 'ignore' })

      applying = true
      child.unref()
      app.quit()
    },
    showMessageBox: (messageOptions) => dialog.showMessageBox(messageOptions)
  })

  return {
    ...service,
    dispose() {
      service.dispose()

      // A staged archive the user did not install is this launch's rubbish. When the swap is
      // running the script still needs it, so it is only removed on an ordinary quit.
      if (!applying) {
        for (const directory of stagingDirectories.splice(0)) {
          rmSync(directory, { recursive: true, force: true })
        }
      }
    }
  }
}
