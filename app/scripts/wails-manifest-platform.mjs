#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs'

/**
 * Fixes up a manifest written by `wails3 updater manifest` (#771). The CLI infers `platform` from
 * the artifact filename, but the published archive is `DutyTracker-<version>-arm64.zip` — the
 * required name omits `darwin`, so the CLI warns and leaves `platform` unset, matching every
 * platform. The endpoint provider then cannot select the darwin/arm64 artifact strictly.
 *
 * Ed25519ph signs the artifact's SHA-512 digest, not the manifest JSON, so adding the explicit
 * `platform`/`arch` fields does not disturb the signature; `wails3 updater verify` still verifies.
 *
 *   node scripts/wails-manifest-platform.mjs dist/latest.json darwin arm64
 */
const [manifestPath, expectedPlatform = 'darwin', expectedArch = 'arm64'] =
  process.argv.slice(2)

function fail(message) {
  console.error(`[wails-manifest-platform] ${message}`)
  process.exit(1)
}

if (!manifestPath) {
  fail('usage: node scripts/wails-manifest-platform.mjs <manifest> [platform] [arch]')
}

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))

if (manifest.schemaVersion !== 1) {
  fail(`schemaVersion = ${JSON.stringify(manifest.schemaVersion)}, want 1`)
}
if (!Array.isArray(manifest.artifacts) || manifest.artifacts.length === 0) {
  fail('manifest has no artifacts')
}

for (const artifact of manifest.artifacts) {
  if (artifact.platform === undefined || artifact.platform === '') {
    artifact.platform = expectedPlatform
  } else if (String(artifact.platform).toLowerCase() !== expectedPlatform) {
    fail(
      `artifact platform is ${JSON.stringify(artifact.platform)}, want ${expectedPlatform}`
    )
  }

  if (artifact.arch === undefined || artifact.arch === '') {
    artifact.arch = expectedArch
  } else if (String(artifact.arch).toLowerCase() !== expectedArch) {
    fail(`artifact arch is ${JSON.stringify(artifact.arch)}, want ${expectedArch}`)
  }

  if (typeof artifact.url !== 'string' || !artifact.url.startsWith('https://')) {
    fail(`artifact url is not HTTPS: ${JSON.stringify(artifact.url)}`)
  }
  if (artifact.digestAlgo !== 'sha512') {
    fail(`artifact digestAlgo is ${JSON.stringify(artifact.digestAlgo)}, want sha512`)
  }
  if (typeof artifact.digest !== 'string' || artifact.digest === '') {
    fail('artifact has no SHA-512 digest')
  }
  if (typeof artifact.signature !== 'string' || artifact.signature === '') {
    fail('artifact has no signature')
  }
}

writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
