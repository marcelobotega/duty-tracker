#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Generates the Wails TypeScript bindings into the git-ignored `frontend/bindings`, or checks that
 * the existing directory matches a fresh generation (#737, #757).
 *
 *   node scripts/wails-bindings.mjs          # regenerate frontend/bindings
 *   node scripts/wails-bindings.mjs --check  # fail when frontend/bindings is stale or missing
 */
const appRoot = fileURLToPath(new URL('..', import.meta.url))
const bindingsDir = join(appRoot, 'frontend', 'bindings')
const check = process.argv.includes('--check')

function wails3Binary() {
  if (process.env.WAILS3) {
    return process.env.WAILS3
  }

  const fallback = join(homedir(), 'go', 'bin', 'wails3')

  return existsSync(fallback) ? fallback : 'wails3'
}

function runBindings(outputDirectory) {
  const args = ['generate', 'bindings', '-ts', '-i']
  if (outputDirectory !== undefined) {
    args.push('-d', outputDirectory)
  }

  const result = spawnSync(wails3Binary(), args, {
    cwd: appRoot,
    stdio: check ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    encoding: 'utf8'
  })

  if (result.error !== undefined) {
    console.error(
      `Unable to run wails3 (${result.error.message}). Install the pinned Wails CLI and add it to PATH.`
    )
    process.exit(1)
  }

  if (result.status !== 0) {
    if (check) {
      process.stdout.write(result.stdout ?? '')
      process.stderr.write(result.stderr ?? '')
    }
    process.exit(result.status ?? 1)
  }
}

function listFiles(root, current = root) {
  if (!existsSync(current)) {
    return []
  }

  const files = []
  for (const entry of readdirSync(current, { withFileTypes: true })) {
    const absolute = join(current, entry.name)
    if (entry.isDirectory()) {
      files.push(...listFiles(root, absolute))
    } else if (entry.isFile()) {
      files.push(relative(root, absolute))
    }
  }

  return files.sort()
}

if (!check) {
  runBindings()
  process.exit(0)
}

const freshParent = mkdtempSync(join(tmpdir(), 'duty-tracker-bindings-'))
const freshDir = join(freshParent, 'bindings')

try {
  runBindings(freshDir)

  if (!existsSync(bindingsDir)) {
    console.error(
      'frontend/bindings is missing; run `wails3 generate bindings -ts -i` in app/ first.'
    )
    process.exitCode = 1
  } else {
    const expected = listFiles(freshDir)
    const actual = listFiles(bindingsDir)
    const problems = []

    for (const file of expected) {
      const actualFile = join(bindingsDir, file)
      if (!existsSync(actualFile)) {
        problems.push(`missing: ${file}`)
      } else if (
        !readFileSync(actualFile).equals(readFileSync(join(freshDir, file)))
      ) {
        problems.push(`stale: ${file}`)
      }
    }
    for (const file of actual) {
      if (!expected.includes(file)) {
        problems.push(`unexpected: ${file}`)
      }
    }

    if (problems.length > 0) {
      console.error('frontend/bindings is stale; regenerate with `wails3 generate bindings -ts -i`.')
      for (const problem of problems) {
        console.error(`  ${problem}`)
      }
      process.exitCode = 1
    } else {
      console.log('frontend/bindings is fresh.')
    }
  }
} finally {
  rmSync(freshParent, { recursive: true, force: true })
}
