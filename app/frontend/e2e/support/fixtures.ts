import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  _electron as electron,
  test as base,
  type ElectronApplication,
  type Page
} from '@playwright/test'
import { packagedAppBinary, requirePackagedApp } from './packaged-app'

/** `app/frontend/`, resolved from this file so the test runs from wherever Playwright was started. */
const appRoot = join(__dirname, '../..')

/**
 * The bundle to drive. `DUTY_TRACKER_E2E_APP` points a rehearsal at another one (an installed copy,
 * a build kept from an older tag); CI exports nothing, so it always tests the bundle it just packaged.
 */
function bundleBinary(): string {
  const override = process.env.DUTY_TRACKER_E2E_APP

  return requirePackagedApp(override && override.length > 0 ? override : packagedAppBinary(appRoot))
}

interface SmokeFixtures {
  /** The launched bundle, for the tests that need to reach the main process directly. */
  app: ElectronApplication
  /** The one window the app opens: the renderer a user sees. */
  page: Page
}

/**
 * The packaged app on a throwaway profile (#509).
 *
 * `--user-data-dir` moves `app.getPath('userData')`, so the store this launch creates is inside
 * `$TMP` and the account's own profile is never opened. The directory is removed even when a step
 * fails, which is what makes a second run start from the wizard again rather than from the previous
 * run's database.
 */
export const test = base.extend<SmokeFixtures>({
  // eslint-disable-next-line no-empty-pattern -- Playwright fixtures destructure their dependencies.
  app: async ({}, use) => {
    const userDataDir = await mkdtemp(join(tmpdir(), 'duty-tracker-e2e-'))
    let app: ElectronApplication | undefined

    try {
      app = await electron.launch({
        executablePath: bundleBinary(),
        args: [`--user-data-dir=${userDataDir}`],
        cwd: appRoot
      })

      await use(app)
    } finally {
      await app?.close().catch(() => {
        // A window the test already closed has nothing left to quit.
      })
      // The store, the Chromium profile and the WAL files are all inside it: a run leaves nothing,
      // including a launch that never became a window.
      await rm(userDataDir, { recursive: true, force: true })
    }
  },
  page: async ({ app }, use) => {
    await use(await app.firstWindow())
  }
})

export { expect } from '@playwright/test'
