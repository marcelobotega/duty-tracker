/**
 * Layer boundaries for the main process. ArchUnit enforced these in the Java app; here it is
 * dependency-cruiser, and a violation fails `pnpm arch` (which CI runs) with a non-zero exit.
 *
 * Paths are matched with `(^|/)src/main/` so the fixture tree under `test/fixtures/depcruise`
 * exercises exactly these rules, both for the real frontend source and for the fixtures.
 *
 * @type {import('dependency-cruiser').IConfiguration}
 */
module.exports = {
  forbidden: [
    {
      name: 'domain-and-usecase-do-not-import-adapters',
      severity: 'error',
      comment:
        'Domain and use cases hold the business rules and stay testable without a window or a database. They may not import the store, the platform layer, or Electron.',
      from: { path: '(^|/)src/main/(domain|usecase)/' },
      to: {
        path: ['(^|/)src/main/(store|platform)/', '^electron(/|$)', '/node_modules/electron/']
      }
    },
    {
      name: 'only-store-imports-sqlite',
      severity: 'error',
      comment:
        'The SQLite driver sits behind the store seam, so it can be swapped for another driver without touching callers.',
      from: { pathNot: '(^|/)src/main/store/' },
      to: { path: '^node:sqlite$' }
    },
    {
      name: 'only-platform-imports-electron',
      severity: 'error',
      comment:
        'Electron lives in the platform layer. Everything else runs, and is tested, without it. The preload is the bridge and may use Electron too; it is not under `src/main` and exposes only declared operations (#487).',
      from: { path: '(^|/)src/main/', pathNot: '(^|/)src/main/platform/' },
      to: { path: ['^electron(/|$)', '/node_modules/electron/'] }
    },
    {
      name: 'contract-imports-no-electron',
      severity: 'error',
      comment:
        'The contract is the one language main, preload and renderer share, so it stays platform-free: a schema importing Electron would drag the platform into the renderer through the bridge types.',
      from: { path: '(^|/)src/contract/' },
      to: { path: ['^electron(/|$)', '/node_modules/electron/'] }
    },
    {
      name: 'contract-imports-no-node-core',
      severity: 'error',
      comment:
        'Same reason as electron: a Node core module in a shared schema is Node in the renderer by proxy, and the renderer has none.',
      from: { path: '(^|/)src/contract/' },
      to: { dependencyTypes: ['core'] }
    }
  ],
  options: {
    doNotFollow: { path: '/node_modules/' },
    tsPreCompilationDeps: true
  }
}
