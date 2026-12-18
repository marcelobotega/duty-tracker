#!/usr/bin/env node
// The one Wails gate: run from app/frontend with `pnpm verify`. It exercises the Go backend, the
// Vue renderer, the generated bindings and both builds in the order CI runs them.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const appRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const frontendRoot = join(appRoot, 'frontend')
const coverageDir = join(appRoot, 'coverage')

function run(label, command, args, options = {}) {
  console.log(`\n==> ${label}: ${command} ${args.join(' ')}`)
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? appRoot,
    stdio: options.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024
  })
  if (result.error) {
    throw new Error(`${label}: ${command} could not run: ${result.error.message}`)
  }
  if (result.status !== 0) {
    if (options.capture) {
      if (result.stdout) process.stdout.write(result.stdout)
      if (result.stderr) process.stderr.write(result.stderr)
    }
    throw new Error(`${label} failed with exit code ${result.status ?? result.signal}`)
  }
  return result
}

function runGoTest() {
  const reportPath = join(coverageDir, 'go-test-report.json')
  console.log('\n==> Go tests: go test -race -covermode=atomic -coverprofile=coverage.out -json ./...')
  const result = spawnSync(
    'go',
    [
      'test',
      '-race',
      '-covermode=atomic',
      '-coverprofile=coverage.out',
      '-json',
      './...'
    ],
    {
      cwd: appRoot,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024
    }
  )
  if (result.error) {
    throw new Error(`Go tests could not run: ${result.error.message}`)
  }
  writeFileSync(reportPath, result.stdout ?? '', 'utf8')
  if (result.stderr) process.stderr.write(result.stderr)

  if (result.status !== 0) {
    for (const line of (result.stdout ?? '').split('\n')) {
      if (line.trim() === '') continue
      try {
        const event = JSON.parse(line)
        if (event.Action === 'output' && typeof event.Output === 'string') {
          process.stdout.write(event.Output)
        }
      } catch {
        process.stdout.write(`${line}\n`)
      }
    }
    throw new Error(`Go tests failed with exit code ${result.status ?? result.signal}`)
  }

  let passed = 0
  let failed = 0
  for (const line of (result.stdout ?? '').split('\n')) {
    if (line.trim() === '') continue
    try {
      const event = JSON.parse(line)
      if (event.Test !== undefined && event.Action === 'pass') passed += 1
      if (event.Test !== undefined && event.Action === 'fail') failed += 1
    } catch {
      // A non-JSON line would already have come from the tool; ignore on success.
    }
  }
  console.log(`go test: ${passed} passed${failed > 0 ? `, ${failed} failed` : ''}`)
}

function checkGofmt() {
  console.log('\n==> gofmt: gofmt -l main.go main_test.go internal golden')
  const result = spawnSync('gofmt', ['-l', 'main.go', 'main_test.go', 'internal', 'golden'], {
    cwd: appRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024
  })
  if (result.error) {
    throw new Error(`gofmt could not run: ${result.error.message}`)
  }
  if (result.status !== 0) {
    process.stderr.write(result.stderr ?? '')
    throw new Error(`gofmt exited with ${result.status}`)
  }
  const unformatted = (result.stdout ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  if (unformatted.length > 0) {
    console.error('Unformatted Go files:')
    for (const file of unformatted) console.error(`  ${file}`)
    throw new Error('gofmt check failed')
  }
}

try {
  mkdirSync(coverageDir, { recursive: true })

  checkGofmt()
  run('Vet Go packages', 'go', ['vet', './...'])
  run('Lint Go packages', 'golangci-lint', ['run'])
  run('Lint renderer', 'pnpm', ['lint'], { cwd: frontendRoot })

  run('Generate Wails bindings', 'node', ['scripts/wails-bindings.mjs'])
  run('Check Wails bindings freshness', 'node', ['scripts/wails-bindings.mjs', '--check'])

  run('Typecheck TypeScript', 'pnpm', ['typecheck'], { cwd: frontendRoot })
  run('Cruise TypeScript layers', 'pnpm', ['arch'], { cwd: frontendRoot })
  run('Check Go architecture', 'go', ['test', './internal/arch'])

  run('Test release scripts', 'node', ['--test', 'scripts/install-sh.test.mjs', 'scripts/wails-manifest-platform.test.mjs'])
  runGoTest()
  run('Run Vitest suites', 'pnpm', ['exec', 'vitest', 'run', '--coverage'], { cwd: frontendRoot })
  run('Write Sonar reports', 'node', ['scripts/sonar-test-execution.mjs'])

  const lcov = join(frontendRoot, 'coverage/lcov.info')
  if (!existsSync(lcov)) {
    throw new Error(`Sonar report missing: ${lcov}`)
  }
  if (!existsSync(join(coverageDir, 'go-test-report.json'))) {
    throw new Error('Sonar report missing: coverage/go-test-report.json')
  }
  if (!existsSync(join(appRoot, 'coverage.out'))) {
    throw new Error('Go coverage report missing: coverage.out')
  }

  run('Build renderer', 'pnpm', ['build'], { cwd: frontendRoot })
  run('Build Go packages', 'go', ['build', './...'])
  console.log('\nverify: PASS')
} catch (error) {
  console.error(`\nverify: FAIL — ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
}
