#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

/**
 * Packaged-bundle launch smoke (#769).
 *
 * Runs `wails3 package GOOS=darwin GOARCH=arm64` (unless `--no-package` is passed), asserts the
 * macOS bundle metadata and ad-hoc signature (without hardened runtime), then launches the real
 * `.app` with `--smoke` twice: once on a fresh temporary profile and once on a copy of the
 * pre-existing database downgraded to schema v3 so the pending migrations and their
 * pre-migration backup run too. Every step exits non-zero on failure.
 *
 *   node scripts/smoke-packaged.mjs
 *   node scripts/smoke-packaged.mjs --no-package
 */
const appRoot = fileURLToPath(new URL('..', import.meta.url))
// Keep this in sync with the last entry of store.Migrations.
const latestSchemaVersion = 5
const args = new Set(process.argv.slice(2))
const unknownArgs = [...args].filter((arg) => arg !== '--no-package')
if (unknownArgs.length > 0) {
  console.error(`[smoke-packaged] unknown option(s): ${unknownArgs.join(' ')}`)
  process.exit(2)
}
const skipPackage = args.has('--no-package')

const appBundle = join(appRoot, 'bin', 'Duty Tracker.app')
const executable = join(appBundle, 'Contents', 'MacOS', 'Duty Tracker')
const plist = join(appBundle, 'Contents', 'Info.plist')
const packageJson = JSON.parse(
  readFileSync(join(appRoot, 'frontend', 'package.json'), 'utf8')
)
const legacyFixture = join(
  appRoot,
  'internal',
  'store',
  'testdata',
  'legacy-v3.db'
)
const environment = {
  ...process.env,
  PATH: `${join(homedir(), 'go', 'bin')}:${process.env.PATH ?? ''}`
}

function fail(message, output = '') {
  console.error(`[smoke-packaged] ${message}`)
  if (output.trim() !== '') {
    console.error(output.trimEnd())
  }
  process.exit(1)
}

function wails3Binary() {
  if (process.env.WAILS3) {
    return process.env.WAILS3
  }
  const fallback = join(homedir(), 'go', 'bin', 'wails3')

  return existsSync(fallback) ? fallback : 'wails3'
}

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, {
    cwd: options.cwd ?? appRoot,
    encoding: 'utf8',
    env: { ...environment, ...(options.env ?? {}) },
    timeout: options.timeout ?? 120_000
  })
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`
  if (result.error) {
    fail(`${command} ${commandArgs.join(' ')} could not run: ${result.error.message}`, output)
  }
  if (result.status !== 0) {
    fail(
      `${command} ${commandArgs.join(' ')} exited with ${result.status ?? result.signal}`,
      output
    )
  }

  return { output, stdout: result.stdout ?? '' }
}

function assertEqual(label, actual, expected) {
  if (actual !== expected) {
    fail(`${label} = ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`)
  }
}

function plistValue(key) {
  return run('plutil', ['-extract', key, 'raw', '-o', '-', plist]).stdout.trim()
}

function assertBundle() {
  if (!existsSync(executable)) {
    fail(`packaged executable is missing at ${executable}`)
  }
  if (!existsSync(plist)) {
    fail(`packaged Info.plist is missing at ${plist}`)
  }

  assertEqual('CFBundleIdentifier', plistValue('CFBundleIdentifier'), 'com.marcelorodrigo.dutytracker')
  assertEqual('CFBundleName', plistValue('CFBundleName'), 'Duty Tracker')
  assertEqual('CFBundleExecutable', plistValue('CFBundleExecutable'), 'Duty Tracker')
  assertEqual('CFBundleShortVersionString', plistValue('CFBundleShortVersionString'), packageJson.version)
  assertEqual('CFBundleVersion', plistValue('CFBundleVersion'), packageJson.version)
  assertEqual('LSMinimumSystemVersion', plistValue('LSMinimumSystemVersion'), '12.0')

  run('codesign', ['--verify', '--deep', '--strict', appBundle])
  const signature = run('codesign', ['-dv', '--verbose=4', appBundle]).output
  if (!signature.includes('Identifier=com.marcelorodrigo.dutytracker')) {
    fail('codesign identifier does not match com.marcelorodrigo.dutytracker', signature)
  }
  const flagsLine = signature
    .split('\n')
    .find((line) => line.includes('flags='))
  if (flagsLine === undefined || !flagsLine.includes('adhoc')) {
    fail('bundle signature is not ad-hoc', signature)
  }
  if (flagsLine.includes('runtime')) {
    fail('bundle signature enables the hardened runtime', signature)
  }
}

function runSmoke(label, smokeArgs) {
  const result = spawnSync(executable, ['--smoke', ...smokeArgs], {
    cwd: appRoot,
    encoding: 'utf8',
    env: environment,
    timeout: 150_000
  })
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`
  if (result.error) {
    fail(`${label}: smoke could not run: ${result.error.message}`, output)
  }
  if (result.status !== 0) {
    fail(
      `${label}: smoke exited with ${result.status ?? result.signal}`,
      output
    )
  }
  if (!output.includes('[smoke] PASS')) {
    fail(`${label}: smoke exited 0 without reporting PASS`, output)
  }
  if (!output.includes(`[smoke] PASS version=${packageJson.version} `)) {
    fail(
      `${label}: packaged binary does not report version ${packageJson.version} (want -ldflags injected AppVersion)`,
      output
    )
  }
  console.log(`[smoke-packaged] ${label}: PASS`)
}

function runLegacySmoke() {
  const legacyRoot = mkdtempSync(join(tmpdir(), 'duty-tracker-smoke-legacy-'))
  const databaseDir = join(legacyRoot, 'Duty Tracker')
  const databasePath = join(databaseDir, 'duty-tracker.db')
  const backupPath = `${databasePath}.v3.bak`

  try {
    mkdirSync(databaseDir, { recursive: true })
    cpSync(legacyFixture, databasePath)

    // Make a copy of the real pre-existing database at schema version 3, with pending migrations,
    // so the packaged launch exercises the migration path and its pre-migrate backup.
    const downgraded = new DatabaseSync(databasePath)
    try {
      downgraded.exec('DROP TABLE app_setting; PRAGMA user_version = 3;')
    } finally {
      downgraded.close()
    }

    runSmoke(`pre-existing database (v3 -> v${latestSchemaVersion} migration)`, [
      `--smoke-data-dir=${legacyRoot}`
    ])

    if (!existsSync(backupPath)) {
      fail(`pre-migrate backup was not written at ${backupPath}`)
    }
    const backup = new DatabaseSync(backupPath)
    try {
      const row = backup.prepare('PRAGMA user_version').get()
      assertEqual('backup user_version', row.user_version, 3)
    } finally {
      backup.close()
    }

    const migrated = new DatabaseSync(databasePath)
    try {
      const version = migrated.prepare('PRAGMA user_version').get()
      assertEqual('migrated user_version', version.user_version, latestSchemaVersion)
      const profile = migrated.prepare('SELECT id, hourly_rate FROM engineer_profile').get()
      if (profile === undefined || profile.id !== 1) {
        fail(`pre-existing engineer profile was not preserved: ${JSON.stringify(profile)}`)
      }
      const periods = migrated.prepare('SELECT COUNT(*) AS total FROM on_call_period').get()
      if (periods.total < 3) {
        fail(`pre-existing periods were not preserved: total=${periods.total}, want >= 3`)
      }
      const incidents = migrated.prepare('SELECT COUNT(*) AS total FROM incident').get()
      if (incidents.total < 3) {
        fail(`pre-existing incidents were not preserved: total=${incidents.total}, want >= 3`)
      }
      const setup = migrated
        .prepare("SELECT value FROM app_setting WHERE key = 'setup_completed_at'")
        .get()
      if (setup === undefined) {
        fail('setup:complete did not record setup_completed_at in the migrated database')
      }
    } finally {
      migrated.close()
    }
  } finally {
    rmSync(legacyRoot, { recursive: true, force: true })
  }
}

if (process.platform !== 'darwin' || process.arch !== 'arm64') {
  fail('the packaged smoke requires a macOS arm64 host')
}

if (!skipPackage) {
  console.log('[smoke-packaged] packaging Duty Tracker.app')
  const packageResult = spawnSync(
    wails3Binary(),
    ['package', 'GOOS=darwin', 'GOARCH=arm64'],
    { cwd: appRoot, env: environment, stdio: 'inherit' }
  )
  if (packageResult.error) {
    fail(`wails3 package could not run: ${packageResult.error.message}`)
  }
  if (packageResult.status !== 0) {
    fail(`wails3 package exited with ${packageResult.status ?? packageResult.signal}`)
  }
}

assertBundle()
runSmoke('fresh profile', [])
runLegacySmoke()
console.log('[smoke-packaged] PASS')
