import { existsSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Where `pnpm package` leaves the bundle, and the binary `electron-builder` signed: the same path
 * `app-release.yml` checks the entitlements of, named once so a config change moves one string.
 */
export const PACKAGED_APP_BINARY = 'dist/mac-arm64/Duty Tracker.app/Contents/MacOS/Duty Tracker'

/** The binary the smoke test drives: the bundle `pnpm package` just wrote, under `app/frontend/`. */
export function packagedAppBinary(root: string): string {
  return join(root, PACKAGED_APP_BINARY)
}

/**
 * Fails with the command that produces the missing bundle rather than Playwright's spawn error. The
 * test is about the packaged app; a run against `out/` or a dev server would not prove the release.
 */
export function requirePackagedApp(binary: string): string {
  if (!existsSync(binary)) {
    throw new Error(
      `the packaged app is not at ${binary}. Run \`pnpm package\` (or \`pnpm package:dir\`) from app/frontend/ ` +
        'first, or set DUTY_TRACKER_E2E_APP to the binary of an existing bundle.'
    )
  }

  return binary
}
