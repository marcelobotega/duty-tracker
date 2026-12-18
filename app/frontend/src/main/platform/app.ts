import { app, dialog, shell } from 'electron'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { systemClock } from '../domain/clock'
import { createHttpCalendarFeedGateway } from '../gateway/calendar-feed'
import { registerOperations } from '../ipc'
import { createHandlers } from '../ipc/handlers'
import { openStore, type Store } from '../store'
import { currentOnCall } from '../usecase/on-call-period'
import { installApplicationMenu } from './application-menu'
import { electronRegistrar } from './ipc'
import { denyPermissions } from './permissions'
import { registerAppProtocol, registerAppScheme } from './protocol'
import { createAppTray, type AppTray } from './tray'
import { applyThemePreference } from './theme'
import { createPlatformUpdateChecker } from './updates'
import { createMainWindowController } from './window'

/** Composition root of the main process: every Electron call lives under `platform/`. */
export function start(): void {
  if (!app.requestSingleInstanceLock()) {
    app.quit()

    return
  }

  registerAppScheme()

  const windows = createMainWindowController()

  app.on('second-instance', () => windows.show())

  // `activate` is the Dock icon on macOS: it brings the window back the same way the tray does.
  app.on('activate', () => windows.show())

  // Set once the tray exists. A closed window is a hidden app, not a quit — but if the platform
  // gave us no tray there is nothing left to click, so the old behaviour stands.
  let tray: AppTray | null = null

  app.on('window-all-closed', () => {
    if (tray === null) {
      app.quit()
    }
  })

  app.on('browser-window-focus', () => tray?.refresh())

  void app.whenReady().then(() => {
    denyPermissions()
    registerAppProtocol()

    const store = openStoreOrReport()

    if (store === undefined) {
      return
    }

    applyThemePreference(store.settings.readTheme())

    const clock = systemClock()
    // The updater stages a signed bundle and tells the open window; the banner it shows is what
    // asks for the restart (#507). A background check never creates a window.
    const updates = createPlatformUpdateChecker({
      notifyReady: (version) => windows.send({ type: 'update-ready', version }),
      onDismiss: (version) => {
        windows.forgetDismissedUpdate(version)
        windows.send({ type: 'update-dismissed', version })
      },
      // A restored update the recheck dropped must also leave the open windows: the same
      // command hides its toast, and the renderer refetches the status behind Settings.
      onStagedCleared: (version) => windows.send({ type: 'update-dismissed', version }),
      enabled: store.settings.readAutoUpdate()
    })
    // The menu and the tray ask for a check with a dialog as its answer: `check` is a promise for
    // Settings → Data (#612), which prints the outcome itself, and a fire-and-forget here.
    const checkForUpdates = (): void => void updates.check({ interactive: true })

    // Handlers before the window: a page that loads first would call a channel nobody listens on.
    app.once('will-quit', () => {
      updates.dispose()
      tray?.destroy()
      store.close()
    })
    let reportSidebarState: (open: boolean | null) => void = () => {}

    registerOperations(
      electronRegistrar((sender) => windows.ownsSender(sender)),
      createHandlers(
        store,
        clock,
        createHttpCalendarFeedGateway(),
        applyThemePreference,
        updates,
        (open) => reportSidebarState(open),
        (url) => {
          void shell.openExternal(url)
        }
      )
    )

    reportSidebarState = installApplicationMenu({
      isPackaged: app.isPackaged,
      show: (command) => windows.show(command),
      send: (command) => windows.send(command),
      checkForUpdates
    }).reportSidebarState

    tray = createTrayOrReport({
      readCurrent: currentOnCall(store.periods, clock),
      toggleWindow: () => windows.toggle(),
      actions: {
        openApp: () => windows.show(),
        logIncident: (periodId) => windows.show({ type: 'log-incident', periodId }),
        report: (periodId) => windows.show({ type: 'open-report', periodId }),
        checkForUpdates,
        quit: () => app.quit()
      }
    })

    windows.show()

    // Launch check plus every 4 hours; the launch check is what makes a user who never opens the
    // menu still receive updates.
    updates.start()
  })
}

/**
 * The menu-bar extra (#506) is what makes this a desktop app, but it is not worth refusing to start
 * over: a platform whose status bar refuses the icon still gets the window, and closing that window
 * quits as it did before the tray existed.
 */
function createTrayOrReport(options: Parameters<typeof createAppTray>[0]): AppTray | null {
  try {
    return createAppTray(options)
  } catch (error) {
    console.error('[tray] the menu-bar icon could not be created', error)

    return null
  }
}

/**
 * Opens the store, or tells the user why it could not and quits. Letting the rejection escape would
 * leave the app running with no window and no message, and a store that cannot be opened is not
 * something the first-run flow (#504) can reach: it opens an empty or seed-only store, and this is the
 * one that will not open at all.
 */
function openStoreOrReport(): Store | undefined {
  const file = join(app.getPath('userData'), 'duty-tracker.db')

  try {
    // Electron hands out the userData path before the directory exists, and SQLite will not create
    // it.
    mkdirSync(dirname(file), { recursive: true })

    return openStore({ file })
  } catch (error) {
    console.error(`[startup] ${file} could not be opened`, error)

    dialog.showErrorBox(
      'Duty Tracker could not start',
      'Your database could not be opened or upgraded, so Duty Tracker has to close. Restart the app; if it fails again, restore the database from a backup.'
    )
    app.quit()

    return undefined
  }
}
