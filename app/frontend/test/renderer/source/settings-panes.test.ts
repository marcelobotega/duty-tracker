import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * Settings' five panes and their layout consume the `App*` layer only (#612): no Nuxt UI tag and no
 * Nuxt UI import may survive in any of them. The five panes are one list (#676), so the sidebar and
 * the layout that titles the pane read `SETTINGS_PANES` rather than naming a route each.
 *
 * It is a source check rather than a render assertion, because a bare `UButton` renders as happily
 * as `AppButton` in a DOM suite; what has to hold is that the file names the wrapper. The renderer
 * cannot read its own files (no Node in the window), so the reading belongs here, with the other
 * architecture checks.
 */
const PAGES = join(dirname(fileURLToPath(import.meta.url)), '../../../src/pages')
const COMPONENTS = join(PAGES, '../components')

/** The layout, its sidebar navigation, its five panes, and the components the panes render. */
const SCREENS: readonly { file: string, path: string }[] = [
  { file: 'SettingsLayout.vue', path: join(PAGES, 'SettingsLayout.vue') },
  { file: 'SettingsSourceList.vue', path: join(COMPONENTS, 'SettingsSourceList.vue') },
  { file: 'SettingsProfilePage.vue', path: join(PAGES, 'SettingsProfilePage.vue') },
  { file: 'SettingsAllowancePage.vue', path: join(PAGES, 'SettingsAllowancePage.vue') },
  { file: 'SettingsFeedPage.vue', path: join(PAGES, 'SettingsFeedPage.vue') },
  { file: 'SettingsDataPage.vue', path: join(PAGES, 'SettingsDataPage.vue') },
  { file: 'SettingsUpdatesPage.vue', path: join(PAGES, 'SettingsUpdatesPage.vue') },
  { file: 'ProfileForm.vue', path: join(COMPONENTS, 'ProfileForm.vue') },
  { file: 'AllowanceTable.vue', path: join(COMPONENTS, 'AllowanceTable.vue') },
  { file: 'AllowanceCell.vue', path: join(COMPONENTS, 'AllowanceCell.vue') }
]

/** Every source file the renderer ships: a component and the modules beside it. */
function rendererFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)

    if (entry.isDirectory()) {
      if (['contract'].includes(entry.name)) {
        return []
      }

      return rendererFiles(path)
    }

    return /\.(vue|ts)$/.test(entry.name) ? [path] : []
  })
}

function vueFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)

    if (entry.isDirectory()) {
      return vueFiles(path)
    }

    return entry.name.endsWith('.vue') ? [path] : []
  })
}

describe('Settings’ panes', () => {
  it.each(SCREENS)('$file names no Nuxt UI component', ({ path }) => {
    expect(readFileSync(path, 'utf8').match(/<U[A-Z]\w*/g) ?? []).toEqual([])
  })

  it.each(SCREENS)('$file imports nothing from Nuxt UI', ({ path }) => {
    expect(readFileSync(path, 'utf8')).not.toMatch(/@nuxt\/ui/)
  })
})

describe('the one list of panes (#676)', () => {
  const LAYOUT = readFileSync(join(PAGES, 'SettingsLayout.vue'), 'utf8')
  const SIDEBAR = readFileSync(join(COMPONENTS, 'SettingsSourceList.vue'), 'utf8')

  it('is `SETTINGS_PANES` in the destinations module', () => {
    const destinations = readFileSync(join(PAGES, '../destinations.ts'), 'utf8')

    expect(destinations.match(/name: 'settings-/g) ?? []).toHaveLength(5)
  })

  it.each([
    ['the layout', LAYOUT],
    ['the sidebar', SIDEBAR]
  ])('%s names no pane route of its own', (_file, source) => {
    expect(source).toContain("from '~/destinations'")
    expect(source).not.toMatch(/settings-(profile|allowance|feed|data|updates)/)
  })

  it('names the five pane routes in the route map and the list only', () => {
    // The palette, the shell and the sidebar read the list; only the router may spell a route out.
    const naming = rendererFiles(join(PAGES, '..'))
      .filter((file) => /settings-(profile|allowance|feed|data|updates)/.test(readFileSync(file, 'utf8')))
      .map((file) => file.slice(file.lastIndexOf('/') + 1))
      .sort()

    expect(naming).toEqual(['destinations.ts', 'router.ts'])
  })
})

describe('the one `Refresh`', () => {
  it('is the feed pane’s and no other screen’s', () => {
    const RENDERER = join(PAGES, '..')

    // A retry is `Try again`; `Refresh` is the feed's word for asking the source again.
    const labelled = vueFiles(RENDERER)
      .filter((file) => />\s*Refresh\s*</.test(readFileSync(file, 'utf8')))
      .map((file) => file.slice(file.lastIndexOf('/') + 1))

    expect(labelled).toEqual(['SettingsFeedPage.vue'])
  })
})
