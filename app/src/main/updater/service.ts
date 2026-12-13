import type { UpdateStatus } from '../../contract/update'
import type { UpdateOutcome } from './check'

export type { UpdateStatus }

/**
 * What the platform layer offers the rest of the app (#507). The menu and the tray call `check`, the
 * window's "Restart to update" button and Settings → Data (#612) read `status`/`check`, and
 * `start`/`dispose` own the launch check and the 4-hour timer.
 *
 * It is an interface here rather than a platform import so the IPC layer and its suites can hold a
 * service without reaching for Electron.
 */
export interface UpdateService {
  /**
   * `interactive` is a user who chose the menu item (a dialog may answer); a background check and
   * the settings pane's inline one stay quiet unless ready. The outcome is the answer for a caller
   * that will print it; the menu and tray ignore it.
   */
  check(options?: { interactive?: boolean }): Promise<UpdateOutcome>
  /**
   * The pane's versions and switches. It never reaches the network, so mounting Settings costs
   * nothing. `dismissed` names the staged version only while this launch remembers dismissing it.
   */
  status(): UpdateStatus
  /**
   * Swaps the staged bundle in and relaunches. A no-op when nothing is staged. A restored bundle
   * installs only once its launch recheck has kept it, so the answer waits for that verdict.
   */
  restart(): Promise<void>
  /** Records this launch's dismissal of the staged version; the quit install is unaffected. */
  dismiss(): void
  /** Turns automatic updates on or off for this launch; Settings persists the choice. */
  setEnabled(enabled: boolean): void
  /** The launch check (which also revalidates a restored pending update) and the 4-hour interval. */
  start(): void
  /**
   * Stops the timer and, when automatic updates are on and a bundle is staged, begins the swap
   * the detached script finishes after this process exits: the next launch is the new version,
   * without the user being asked again.
   */
  dispose(): void
}

/** The service suites that are not about updates get: it does nothing and needs no platform. */
export function noUpdateService(): UpdateService {
  return {
    // A build with no updater cannot answer for a release, so it never claims to be the latest.
    check: async () => ({
      kind: 'failed',
      message: 'This build does not check for updates.'
    }),
    status: () => ({ version: '0.0.0', staged: null, dismissed: false, enabled: false }),
    async restart() {},
    dismiss() {},
    setEnabled() {},
    start() {},
    dispose() {}
  }
}
