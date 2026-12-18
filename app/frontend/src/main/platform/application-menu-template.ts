import type { MenuItemConstructorOptions } from 'electron'
import type { AppDestination, AppCommand } from '~/contract/commands'

/**
 * The application menu (#506, #614): the standard macOS shape — app, File, Edit, View, Window, Help
 * — with every shortcut a menu accelerator over the one command channel.
 *
 * Built as data for the same reason the tray menu is: a suite can assert each accelerator and what
 * it reaches without an app. Nothing here calls a `BrowserWindow`; `show` is the controller's, so a
 * menu item works when the window is closed and the app lives in the tray.
 */
export interface ApplicationMenuContext {
  /** `app.getName()`, the app menu's label. */
  readonly appName: string
  /** Whether this is a packaged build; only then are the debugging items absent. */
  readonly isPackaged: boolean
  show(command: AppCommand): void
  readonly sidebarOpen: boolean | null
  toggleSidebar(): void
  checkForUpdates(): void
  openHelp(): void
}

/** A destination row: its label, its accelerator and the screen it names. */
function destinationItem(
  context: ApplicationMenuContext,
  label: string,
  accelerator: string,
  destination: AppDestination
): MenuItemConstructorOptions {
  return {
    label,
    accelerator,
    click: () => context.show({ type: 'navigate', destination })
  }
}

/**
 * The Edit and Window menus are Electron's own roles, so copy/paste, Minimize and Zoom stay native.
 * `⌘W` is `role: 'close'` and `⌘Q` is `role: 'quit'`: closing the window leaves the app in the tray,
 * so a third quit-shaped item would be a lie.
 */
export function applicationMenuTemplate(
  context: ApplicationMenuContext
): MenuItemConstructorOptions[] {
  let sidebarLabel = 'Toggle Sidebar'

  if (context.sidebarOpen === true) {
    sidebarLabel = 'Hide Sidebar'
  } else if (context.sidebarOpen === false) {
    sidebarLabel = 'Show Sidebar'
  }

  return [
    {
      label: context.appName,
      submenu: [
        { role: 'about', label: 'About Duty Tracker' },
        // There is no `preferences` role on macOS; `⌘,` has to be an ordinary item.
        {
          label: 'Settings…',
          accelerator: 'CmdOrCtrl+,',
          click: () => context.show({ type: 'navigate', destination: 'settings' })
        },
        { label: 'Check for Updates…', click: () => context.checkForUpdates() },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit', label: 'Quit Duty Tracker', accelerator: 'CmdOrCtrl+Q' }
      ]
    },
    {
      label: 'File',
      submenu: [
        // A command of its own, because it opens the period sheet rather than navigating.
        {
          label: 'New Period…',
          accelerator: 'CmdOrCtrl+N',
          click: () => context.show({ type: 'new-period' })
        },
        { type: 'separator' },
        // Closes the window; the app stays in the tray. Never quit.
        { role: 'close', label: 'Close', accelerator: 'CmdOrCtrl+W' }
      ]
    },
    { role: 'editMenu' },
    {
      // Not `viewMenu`: Reload and Toggle Developer Tools are debugging controls inappropriate in a
      // debugging back door. The zoom and full-screen roles stay, and the two development items
      // exist only in an unpackaged build.
      label: 'View',
      submenu: [
        {
          label: sidebarLabel,
          id: 'toggle-sidebar',
          accelerator: 'Control+Command+S',
          enabled: context.sidebarOpen !== null,
          click: () => context.toggleSidebar()
        },
        {
          label: 'Quick Open…',
          accelerator: 'CmdOrCtrl+K',
          click: () => context.show({ type: 'quick-open' })
        },
        { type: 'separator' },
        destinationItem(context, 'Current', 'CmdOrCtrl+1', 'current'),
        destinationItem(context, 'Periods', 'CmdOrCtrl+2', 'periods'),
        destinationItem(context, 'Settings', 'CmdOrCtrl+3', 'settings'),
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        ...(context.isPackaged
          ? []
          : [
              { type: 'separator' as const },
              { role: 'reload' as const },
              { role: 'toggleDevTools' as const }
            ]),
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [{ label: 'Duty Tracker on GitHub', click: () => context.openHelp() }]
    }
  ]
}
