import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const appRoot = fileURLToPath(new URL('../../', import.meta.url))
const fixtures = 'test/fixtures/depcruise'
const dependencyCruiserBin = binPath()

interface Violation {
  rule: { name: string; severity: string }
  from: string
  to: string
}

interface CruiseOutput {
  summary: { violations: Violation[] }
}

function binPath(): string {
  const packageDir = join(appRoot, 'node_modules', 'dependency-cruiser')
  const { bin } = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8')) as {
    bin: Record<string, string>
  }

  return join(packageDir, bin['dependency-cruiser'])
}

function runDependencyCruiser(target: string, outputType?: 'json') {
  return spawnSync(
    process.execPath,
    [
      dependencyCruiserBin,
      target,
      '--config',
      '.dependency-cruiser.cjs',
      ...(outputType === undefined ? [] : ['--output-type', outputType])
    ],
    { cwd: appRoot, encoding: 'utf8' }
  )
}

function cruiseJson(target: string): CruiseOutput {
  return JSON.parse(runDependencyCruiser(target, 'json').stdout) as CruiseOutput
}

/** The rule name and the edge, with dependency paths flattened so an Electron upgrade cannot break it. */
function describeViolation(violation: Violation): string {
  return `${violation.rule.name}: ${relative(appRoot, violation.from).split(sep).join('/')} -> ${target(violation.to)}`
}

function target(to: string): string {
  if (to === 'node:sqlite') {
    return 'node:sqlite'
  }

  if (/(^|\/)node_modules\/(\.pnpm\/[^/]+\/node_modules\/)?electron\//.test(to)) {
    return 'electron'
  }

  // A bare specifier is a Node core module: dependency-cruiser drops the `node:` prefix, so
  // `node:fs` arrives as `fs`.
  if (!to.includes('/')) {
    return to
  }

  return relative(appRoot, to).split(sep).join('/')
}

describe('architecture rules', () => {
  it('rejects each violation the three rules exist to catch, and only those', () => {
    const { summary } = cruiseJson(fixtures)

    expect(summary.violations.map(describeViolation).sort()).toEqual(
      [
        // The contract may not reach for a platform: it is what main, preload and renderer share.
        'contract-imports-no-electron: test/fixtures/depcruise/src/contract/leaky-contract-electron.ts -> electron',
        'contract-imports-no-node-core: test/fixtures/depcruise/src/contract/leaky-contract-node.ts -> fs',
        // Electron in the domain, and in an IPC handler.
        'only-platform-imports-electron: test/fixtures/depcruise/src/main/domain/leaky-domain.ts -> electron',
        'only-platform-imports-electron: test/fixtures/depcruise/src/main/ipc/leaky-ipc.ts -> electron',
        // Electron's own subpath imports (`electron/main`) are the same violation.
        'only-platform-imports-electron: test/fixtures/depcruise/src/main/ipc/leaky-ipc-subpath.ts -> electron/main',
        // The SQLite driver outside the store seam.
        'only-store-imports-sqlite: test/fixtures/depcruise/src/main/ipc/leaky-ipc.ts -> node:sqlite',
        // Business rules reaching into an adapter.
        `domain-and-usecase-do-not-import-adapters: ${fixtures}/src/main/domain/leaky-domain.ts -> electron`,
        `domain-and-usecase-do-not-import-adapters: ${fixtures}/src/main/domain/leaky-domain.ts -> ${fixtures}/src/main/platform/window.ts`,
        `domain-and-usecase-do-not-import-adapters: ${fixtures}/src/main/domain/leaky-domain.ts -> ${fixtures}/src/main/store/connection.ts`,
        `domain-and-usecase-do-not-import-adapters: ${fixtures}/src/main/usecase/leaky-usecase.ts -> ${fixtures}/src/main/platform/window.ts`
      ].sort()
    )
  })

  it('leaves the store importing SQLite and the platform importing Electron alone', () => {
    const { summary } = cruiseJson(fixtures)
    const flagged = summary.violations.map((violation) => relative(appRoot, violation.from))

    expect(flagged.some((file) => file.endsWith('store/connection.ts'))).toBe(false)
    expect(flagged.some((file) => file.endsWith('platform/allowed-platform.ts'))).toBe(false)
    expect(flagged.some((file) => file.endsWith('platform/allowed-platform-subpath.ts'))).toBe(false)
  })

  it('exits non-zero so a violation fails the build', () => {
    const { status } = runDependencyCruiser(fixtures)

    expect(status).not.toBe(0)
  })
})
