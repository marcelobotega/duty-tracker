import { app, Menu, Tray, nativeImage } from 'electron'
import { join } from 'node:path'
import type { CurrentOnCall } from '../usecase/on-call-period'
import { trayMenuTemplate, trayStatusToolTip, type TrayMenuActions } from './tray-menu'

/**
 * The menu-bar extra (#506). macOS remembers where a status item sits by its autosave name, and
 * Electron derives that name from the GUID given to the `Tray` constructor — so the identifier is
 * fixed, not generated: a new one per launch would put the icon back in the middle of the menu bar
 * every time.
 */
export const TRAY_ID = '3f1d5a9e-6c4b-4a52-9a2e-0a5c1b7e8d31'

/** How often the status line is recomputed; a handover is a minute boundary, not an event. */
export const TRAY_REFRESH_INTERVAL_MS = 60_000

export interface AppTrayOptions {
  /** Read again for every refresh, so the menu can never show yesterday's handover. */
  readCurrent(): CurrentOnCall
  actions: TrayMenuActions
  /** Left-click: visible and focused means hide, anything else means bring it forward. */
  toggleWindow(): void
}

export interface AppTray {
  refresh(): void
  destroy(): void
}

/**
 * The template image macOS paints in the menu-bar's own colour: black pixels whose alpha is the
 * glyph, so the same file reads correctly on a light and a dark menu bar.
 */
/** Where electron-builder puts `extraResources` (#508). */
export function packagedTrayIconPath(resourcesPath: string): string {
  return join(resourcesPath, 'tray', 'dutyTemplate.png')
}

/** The checkout keeps the same directory under the app root. */
export function checkoutTrayIconPath(appPath: string): string {
  return join(appPath, 'resources', 'tray', 'dutyTemplate.png')
}

export function createAppTray(options: AppTrayOptions): AppTray {
  const icon = nativeImage.createFromPath(
    app.isPackaged
      ? packagedTrayIconPath(process.resourcesPath)
      : checkoutTrayIconPath(app.getAppPath())
  )
  // The filename already ends in `Template`; saying it again is harmless and keeps the intent
  // explicit if the asset is ever renamed.
  icon.setTemplateImage(true)

  const tray = new Tray(icon, TRAY_ID)

  const menu = (): Menu => Menu.buildFromTemplate(trayMenuTemplate(options.readCurrent(), options.actions))

  const refresh = (): void => {
    const current = options.readCurrent()

    tray.setToolTip(trayStatusToolTip(current))

    if (process.platform !== 'darwin') {
      // Windows and Linux open the menu themselves on right-click, so the menu has to be installed.
      tray.setContextMenu(menu())
    }
  }

  let timer: NodeJS.Timeout

  try {
    if (process.platform === 'darwin') {
      // No `setContextMenu` on macOS: it would replace the left-click toggle with a menu. The menu
      // is built when it is asked for, which is also the freshest it can be.
      tray.on('right-click', () => tray.popUpContextMenu(menu()))
    }

    tray.on('click', () => options.toggleWindow())

    refresh()

    timer = setInterval(refresh, TRAY_REFRESH_INTERVAL_MS)
    // A timer must not be the reason the process stays alive after Quit.
    timer.unref()
  } catch (error) {
    // A half-built status item would outlive the failure, and `start()` would report an app with a
    // broken tray it cannot destroy.
    tray.destroy()

    throw error
  }

  return {
    refresh,
    destroy() {
      clearInterval(timer)
      tray.destroy()
    }
  }
}
