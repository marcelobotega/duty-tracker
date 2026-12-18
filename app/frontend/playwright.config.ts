import { defineConfig } from '@playwright/test'

/**
 * The packaged-app smoke test (#509). Nothing here starts a dev server: `e2e/smoke.spec.ts` launches
 * the `.app` that `pnpm package` wrote, so the test sees the asar, the `app://` protocol handler and
 * the ad-hoc signature a user would get — the things `pnpm verify` cannot open a window on.
 *
 * `pnpm test:e2e` is deliberately outside `pnpm verify`: building and running the macOS bundle needs
 * a macOS host, while `verify` also runs on the Linux CI image. `app-release.yml` runs this after
 * `pnpm package`, so a broken release fails before it is published.
 */
export default defineConfig({
  testDir: './e2e',
  // One app, one store, one clock: a second worker would race the first for the same window.
  workers: 1,
  fullyParallel: false,
  // A cold start of an ad-hoc-signed bundle is seconds; the budget is for a loaded CI host.
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: 'list',
  use: {
    // The window marks its e2e hooks with `data-test`, the same attribute the renderer suites use.
    testIdAttribute: 'data-test'
  }
})
