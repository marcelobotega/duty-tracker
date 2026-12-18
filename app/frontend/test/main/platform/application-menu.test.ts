import { describe, expect, it, vi } from 'vitest'

const {
  setAboutPanelOptions,
  setApplicationMenu,
  buildFromTemplate,
  openExternal,
  getName,
  getVersion
} = vi.hoisted(() => ({
  setAboutPanelOptions: vi.fn(),
  setApplicationMenu: vi.fn(),
  buildFromTemplate: vi.fn((template: unknown) => ({ template })),
  openExternal: vi.fn(async () => {}),
  getName: vi.fn(() => 'Duty Tracker'),
  getVersion: vi.fn(() => '1.4.2')
}))

vi.mock('electron', () => ({
  app: { getName, getVersion, setAboutPanelOptions },
  Menu: { setApplicationMenu, buildFromTemplate },
  shell: { openExternal }
}))

const { installApplicationMenu } = await import('../../../src/main/platform/application-menu')

interface BuiltMenuItem {
  id?: string
  label?: string
  enabled?: boolean
  role?: string
  accelerator?: string
  click?: () => void
  submenu?: BuiltMenuItem[]
}

/** The items the installer handed to Electron, depth first. */
function builtItems(): BuiltMenuItem[] {
  const built = buildFromTemplate.mock.results.at(-1)?.value as { template: BuiltMenuItem[] }
  const walk = (entries: BuiltMenuItem[]): BuiltMenuItem[] =>
    entries.flatMap((entry) => [entry, ...walk(entry.submenu ?? [])])

  return walk(built.template)
}

function row(label: string): BuiltMenuItem | undefined {
  return builtItems().find((entry) => entry.label === label)
}

describe('installApplicationMenu', () => {
  it('names the app and its own version in the About panel', () => {
    installApplicationMenu({ isPackaged: true, show: vi.fn(), send: vi.fn(), checkForUpdates: vi.fn() })

    expect(setAboutPanelOptions).toHaveBeenCalledWith({
      applicationName: 'Duty Tracker',
      applicationVersion: '1.4.2'
    })
  })

  it('drops the build number rather than copying the release version into it', () => {
    installApplicationMenu({ isPackaged: true, show: vi.fn(), send: vi.fn(), checkForUpdates: vi.fn() })

    const options = setAboutPanelOptions.mock.calls[0]?.[0] as Record<string, unknown>

    expect(options).not.toHaveProperty('version')
  })

  it('labels the menu with app.getName() rather than a second literal', () => {
    getName.mockReturnValueOnce('Duty Tracker')

    installApplicationMenu({ isPackaged: true, show: vi.fn(), send: vi.fn(), checkForUpdates: vi.fn() })

    const built = buildFromTemplate.mock.results.at(-1)?.value as { template: BuiltMenuItem[] }

    expect(built.template[0]?.label).toBe('Duty Tracker')
  })

  it('installs the built template as the application menu', () => {
    installApplicationMenu({ isPackaged: true, show: vi.fn(), send: vi.fn(), checkForUpdates: vi.fn() })

    expect(buildFromTemplate).toHaveBeenCalledOnce()
    expect(setApplicationMenu).toHaveBeenCalledWith(buildFromTemplate.mock.results[0]?.value)
  })

  it('sends a menu item’s command through the window controller', () => {
    const show = vi.fn()

    installApplicationMenu({ isPackaged: true, show, send: vi.fn(), checkForUpdates: vi.fn() })

    row('New Period…')?.click?.()

    expect(show).toHaveBeenCalledWith({ type: 'new-period' })
  })

  it('rebuilds the menu from the renderer’s sidebar report and toggles through send (#675)', () => {
    const send = vi.fn()
    const show = vi.fn()
    const menu = installApplicationMenu({ isPackaged: true, show, send, checkForUpdates: vi.fn() })
    const builds = buildFromTemplate.mock.calls.length

    expect(row('Toggle Sidebar')?.enabled).toBe(false)

    menu.reportSidebarState(true)
    expect(buildFromTemplate.mock.calls).toHaveLength(builds + 1)
    expect(row('Hide Sidebar')?.enabled).toBe(true)

    row('Hide Sidebar')?.click?.()
    expect(send).toHaveBeenCalledWith({ type: 'toggle-sidebar' })
    expect(show).not.toHaveBeenCalled()

    menu.reportSidebarState(true)
    expect(buildFromTemplate.mock.calls).toHaveLength(builds + 1)

    menu.reportSidebarState(null)
    expect(row('Toggle Sidebar')?.enabled).toBe(false)
  })

  it('opens the repository in the browser rather than inside the window', () => {
    installApplicationMenu({ isPackaged: true, show: vi.fn(), send: vi.fn(), checkForUpdates: vi.fn() })

    row('Duty Tracker on GitHub')?.click?.()

    expect(openExternal).toHaveBeenCalledWith('https://github.com/marcelorodrigo/duty-tracker')
  })
})
