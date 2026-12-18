import { app, Menu, shell } from 'electron'
import type { AppCommand } from '~/contract/commands'
import { REPOSITORY_URL } from '~/contract/links'
import { applicationMenuTemplate } from './application-menu-template'
import { externalUrlFor } from './navigation-policy'

export interface ApplicationMenuOptions {
  isPackaged: boolean
  /** The window controller's `show`: creates a closed window and delivers the command. */
  show(command: AppCommand): void
  send(command: AppCommand): void
  checkForUpdates(): void
}

export interface ApplicationMenu {
  reportSidebarState(open: boolean | null): void
}

/**
 * Installs the application menu and the About panel it opens (#506, #614). The panel reads the
 * version from the running app, so About and the bundle a user downloaded cannot disagree.
 *
 * About stays the native panel and names one number: `applicationVersion` is the release version,
 * and `version` — the build number — is dropped because this build has none. The repository link
 * lives in Help, where it is clickable, and `credits` stays empty. electron-builder's `mac.icon`
 * supplies the panel's icon, which is the same `build/icon.png` the Dock shows.
 *
 * `app.getName()` prefers `productName`, so the menu's first label and the panel's
 * `applicationName` are the same name; `app.setName` is never called, because it moves `userData`.
 * */
export function installApplicationMenu(options: ApplicationMenuOptions): ApplicationMenu {
  const name = app.getName()

  app.setAboutPanelOptions({
    applicationName: name,
    applicationVersion: app.getVersion()
  })

  let sidebarOpen: boolean | null = null

  const build = (): void => {
    Menu.setApplicationMenu(
      Menu.buildFromTemplate(
        applicationMenuTemplate({
          appName: name,
          isPackaged: options.isPackaged,
          sidebarOpen,
          toggleSidebar: () => options.send({ type: 'toggle-sidebar' }),
          show: options.show,
          checkForUpdates: options.checkForUpdates,
          openHelp: () => {
            const external = externalUrlFor(REPOSITORY_URL)

            if (external !== null) {
              void shell.openExternal(external)
            }
          }
        })
      )
    )
  }

  build()

  return {
    reportSidebarState(open) {
      if (open === sidebarOpen) {
        return
      }

      sidebarOpen = open
      build()
    }
  }
}
