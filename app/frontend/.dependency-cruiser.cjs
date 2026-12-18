/**
 * Layer boundaries for the TypeScript renderer. The Go side has its own architecture test
 * (`internal/arch`), so dependency-cruiser's remaining job is the renderer's sandbox contract:
 * no Node core module may reach the browser program, static or dynamic, and no test-only path may
 * be imported by screen code.
 *
 * @type {import('dependency-cruiser').IConfiguration}
 */
module.exports = {
  forbidden: [
    {
      name: 'renderer-imports-no-node-core',
      severity: 'error',
      comment:
        'The renderer runs in WKWebView without Node: filesystem, process and network work belongs to Go behind a bound operation.',
      from: { path: '^src/' },
      to: { dependencyTypes: ['core'] }
    },
    {
      name: 'renderer-stays-in-src',
      severity: 'error',
      comment:
        'Application code may import only renderer sources; test support and fixtures are not part of the shipped program.',
      from: { path: '^src/' },
      to: { path: '^test/' }
    }
  ],
  options: {
    doNotFollow: { path: '/node_modules/' },
    tsPreCompilationDeps: true
  }
}
