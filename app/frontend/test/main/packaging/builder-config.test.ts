import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * The macOS package (#508): one arm64 `.zip` of an ad-hoc-signed `.app`, nothing else. This is a
 * configuration test — it cannot prove electron-builder builds it, which `pnpm package` does — but it
 * proves the decisions that are easy to lose in a refactor: a `.dmg` target reappearing, the signed
 * entitlement falling out of the config, or hardened runtime being switched back on and breaking the
 * updater's bundle swap.
 */
const appRoot = fileURLToPath(new URL('../../../', import.meta.url))
const config = JSON.parse(readFileSync(join(appRoot, 'electron-builder.json'), 'utf8')) as {
  directories?: { output?: string; buildResources?: string }
  files?: string[]
  extraResources?: { from?: string; to?: string }[]
  artifactName?: string
  asar?: boolean
  mac?: {
    target?: { target?: string; arch?: string[] }[]
    identity?: string
    hardenedRuntime?: boolean
    gatekeeperAssess?: boolean
    entitlements?: string
    entitlementsInherit?: string
  }
}

const mac = config.mac ?? {}
const targets = mac.target ?? []

describe('electron-builder.json', () => {
  it('builds one arm64 zip and never a dmg', () => {
    expect(targets.map((target) => target.target)).toEqual(['zip'])
    expect(targets.flatMap((target) => target.arch ?? [])).toEqual(['arm64'])
    expect(config).not.toHaveProperty('dmg')
  })

  it('signs ad-hoc, without hardened runtime or a Gatekeeper assessment that would fail', () => {
    expect(mac.identity).toBe('-')
    expect(mac.hardenedRuntime).toBe(false)
    expect(mac.gatekeeperAssess).toBe(false)
  })

  it('carries the disable-library-validation entitlement into the bundle and its helpers', () => {
    for (const path of [mac.entitlements, mac.entitlementsInherit]) {
      expect(path).toBe('../build/entitlements.mac.plist')
      expect(existsSync(join(appRoot, path as string))).toBe(true)
    }

    const entitlements = readFileSync(join(appRoot, '../build/entitlements.mac.plist'), 'utf8')

    expect(entitlements).toMatch(
      /<key>com\.apple\.security\.cs\.disable-library-validation<\/key>\s*<true\/>/
    )
  })

  it('ships the built app and the tray icon where the platform layer reads them', () => {
    expect(config.files).toEqual(expect.arrayContaining(['out/**/*', 'package.json']))
    expect(config.asar).toBe(true)
    // `src/main/platform/tray.ts` reads `<resources>/tray/dutyTemplate.png` in a packaged build.
    expect(config.extraResources).toEqual([{ from: '../resources/tray', to: 'tray' }])
    expect(existsSync(join(appRoot, '../resources/tray/dutyTemplate.png'))).toBe(true)
  })

  it('hands electron-builder the bundle icon it discovers under its build resources', () => {
    // No `mac.icon` key: electron-builder 26 looks for `<buildResources>/icon.png` and writes the
    // `.icns` from it, which is what keeps Electron's own icon out of the Dock.
    expect(config.mac).not.toHaveProperty('icon')
    expect(config.directories?.buildResources).toBe('../build')

    const icon = readFileSync(join(appRoot, '..', 'build', 'icon.png'))

    expect(icon.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    )
    expect(icon.toString('latin1', 12, 16)).toBe('IHDR')
    // 1024 × 1024: the largest size the generated `.icns` carries.
    expect([icon.readUInt32BE(16), icon.readUInt32BE(20)]).toEqual([1024, 1024])
  })

  it('names the archive without a space, so the release URL and the installer agree', () => {
    expect(config.artifactName).toBe('DutyTracker-${version}-${arch}.${ext}')
  })

  it('writes artefacts to dist/ rather than into the checkout', () => {
    expect(config.directories?.output).toBe('dist')
  })
})
