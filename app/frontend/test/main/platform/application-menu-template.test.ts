import type { MenuItemConstructorOptions } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import type { AppCommand } from '../../../src/contract/commands'
import { applicationMenuTemplate } from '../../../src/main/platform/application-menu-template'

function context(isPackaged = true, sidebarOpen: boolean | null = true) {
  return {
    appName: 'Duty Tracker',
    isPackaged,
    show: vi.fn<(command: AppCommand) => void>(),
    toggleSidebar: vi.fn<() => void>(),
    sidebarOpen,
    checkForUpdates: vi.fn(),
    openHelp: vi.fn()
  }
}

function submenu(item: MenuItemConstructorOptions): MenuItemConstructorOptions[] {
  return (item.submenu ?? []) as MenuItemConstructorOptions[]
}

/** Every item of the template, depth first, so an accelerator cannot hide in a submenu. */
function items(template: MenuItemConstructorOptions[]): MenuItemConstructorOptions[] {
  return template.flatMap((item) => [item, ...items(submenu(item))])
}

function item(template: MenuItemConstructorOptions[], label: string): MenuItemConstructorOptions {
  const found = items(template).find((candidate) => candidate.label === label)

  if (found === undefined) {
    throw new Error(`no menu item labelled ${label}`)
  }

  return found
}

/** What a click sends, without an Electron MenuItem to hand it. */
function press(template: MenuItemConstructorOptions[], label: string): void {
  item(template, label).click?.({} as never, undefined, {} as never)
}

describe('the application menu', () => {
  it('has the standard macOS shape, labelled with the app name', () => {
    const template = applicationMenuTemplate(context())

    expect(template.map((entry) => entry.label ?? entry.role)).toEqual([
      'Duty Tracker',
      'File',
      'editMenu',
      'View',
      'windowMenu',
      'help'
    ])
  })

  it('puts About first and Check for Updates beside it', () => {
    const handlers = context()
    const template = applicationMenuTemplate(handlers)
    const appMenu = submenu(template[0] ?? {})

    expect(appMenu[0]).toMatchObject({ role: 'about', label: 'About Duty Tracker' })

    press(template, 'Check for Updates…')
    expect(handlers.checkForUpdates).toHaveBeenCalledOnce()
  })

  it('toggles the sidebar from View on ⌃⌘S, labelled from the reported state (#675)', () => {
    const handlers = context(true, true)
    const template = applicationMenuTemplate(handlers)
    const toggle = item(template, 'Hide Sidebar')

    expect(toggle.id).toBe('toggle-sidebar')
    expect(toggle.accelerator).toBe('Control+Command+S')
    expect(toggle.enabled).toBe(true)
    press(template, 'Hide Sidebar')
    expect(handlers.toggleSidebar).toHaveBeenCalledOnce()
    expect(handlers.show).not.toHaveBeenCalled()
  })

  it('says Show Sidebar when the renderer reports the sidebar hidden', () => {
    const template = applicationMenuTemplate(context(true, false))

    expect(item(template, 'Show Sidebar').enabled).toBe(true)
  })

  it('disables Toggle Sidebar while the renderer reports no decision', () => {
    const template = applicationMenuTemplate(context(true, null))

    expect(item(template, 'Toggle Sidebar').enabled).toBe(false)
  })

  it('opens Settings from the app menu on the comma shortcut', () => {
    const handlers = context()
    const template = applicationMenuTemplate(handlers)
    const settings = item(template, 'Settings…')

    expect(settings.accelerator).toBe('CmdOrCtrl+,')
    press(template, 'Settings…')

    expect(handlers.show).toHaveBeenCalledWith({
      type: 'navigate',
      destination: 'settings'
    } satisfies AppCommand)
  })

  it('opens the period sheet from New Period… on ⌘N', () => {
    const handlers = context()
    const template = applicationMenuTemplate(handlers)

    expect(item(template, 'New Period…').accelerator).toBe('CmdOrCtrl+N')
    press(template, 'New Period…')

    expect(handlers.show).toHaveBeenCalledWith({ type: 'new-period' } satisfies AppCommand)
  })

  it('opens Quick Open… on ⌘K as a command, not a destination', () => {
    const handlers = context()
    const template = applicationMenuTemplate(handlers)

    expect(item(template, 'Quick Open…').accelerator).toBe('CmdOrCtrl+K')
    press(template, 'Quick Open…')

    expect(handlers.show).toHaveBeenCalledWith({ type: 'quick-open' } satisfies AppCommand)
  })

  it('navigates to the three destinations on ⌘1, ⌘2 and ⌘3', () => {
    const handlers = context()
    const template = applicationMenuTemplate(handlers)

    expect(item(template, 'Current').accelerator).toBe('CmdOrCtrl+1')
    expect(item(template, 'Periods').accelerator).toBe('CmdOrCtrl+2')
    expect(item(template, 'Settings').accelerator).toBe('CmdOrCtrl+3')

    press(template, 'Current')
    press(template, 'Periods')
    press(template, 'Settings')

    expect(handlers.show.mock.calls.map(([command]) => command)).toEqual([
      { type: 'navigate', destination: 'current' },
      { type: 'navigate', destination: 'periods' },
      { type: 'navigate', destination: 'settings' }
    ])
  })

  it('pins every shortcut, and nothing uses ⌘4', () => {
    const accelerators = items(applicationMenuTemplate(context()))
      .map((entry) => entry.accelerator)
      .filter((accelerator): accelerator is string => accelerator !== undefined)

    expect(accelerators.sort()).toEqual([
      'CmdOrCtrl+,',
      'CmdOrCtrl+1',
      'CmdOrCtrl+2',
      'CmdOrCtrl+3',
      'CmdOrCtrl+K',
      'CmdOrCtrl+N',
      'CmdOrCtrl+Q',
      'CmdOrCtrl+W',
      'Control+Command+S'
    ])
    // Every accelerator above is on a row of the contract; `⌘4` has nothing behind it.
    expect(accelerators).not.toContain('CmdOrCtrl+4')
  })

  it('closes the window on ⌘W and quits on ⌘Q, with no third quit-shaped item', () => {
    const template = applicationMenuTemplate(context())

    expect(item(template, 'Close')).toMatchObject({ role: 'close', accelerator: 'CmdOrCtrl+W' })
    expect(item(template, 'Quit Duty Tracker')).toMatchObject({
      role: 'quit',
      accelerator: 'CmdOrCtrl+Q'
    })

    const quitShaped = items(template).filter(
      (entry) => entry.role === 'quit' || entry.role === 'close'
    )

    expect(quitShaped).toHaveLength(2)
  })

  it('offers the zoom and full-screen roles in a packaged build, without the debug items', () => {
    const view = submenu(applicationMenuTemplate(context(true))[3] ?? {})
    const roles = view.map((entry) => entry.role)

    expect(roles).toContain('zoomIn')
    expect(roles).toContain('togglefullscreen')
    expect(roles).not.toContain('reload')
    expect(roles).not.toContain('toggleDevTools')
  })

  it('keeps Reload and Developer Tools for an unpackaged build', () => {
    const view = submenu(applicationMenuTemplate(context(false))[3] ?? {})
    const roles = view.map((entry) => entry.role)

    expect(roles).toContain('reload')
    expect(roles).toContain('toggleDevTools')
  })

  it('opens the repository from Help', () => {
    const handlers = context()
    const template = applicationMenuTemplate(handlers)

    press(template, 'Duty Tracker on GitHub')
    expect(handlers.openHelp).toHaveBeenCalledOnce()
  })
})
