import { BrowserWindow } from 'electron'
import { join } from 'node:path'
import type { AppCommand } from '../../contract/commands'
import { APP_COMMAND_CHANNEL } from '../../contract/names'
import { TITLEBAR_HEIGHT } from '../../contract/window'
import { APP_ENTRY_URL } from './protocol-rules'
import { hardenWindow } from './security'
import { currentWindowCanvas, onThemeUpdated } from './theme'

/**
 * The one window the app keeps (#506). The tray, the application menu and a second launch all need
 * to bring it forward, and after the window is closed they need to be able to create it again — so
 * nobody else holds a `BrowserWindow` reference.
 */
export interface MainWindowController {
  /** Show and focus the window, creating it if it was closed; then deliver the command. */
  show(command?: AppCommand): void
  /** The tray's left click toggles visibility: visible hides, anything else comes forward. */
  toggle(): void
  /**
   * A command for a window that already exists (#507). Unlike `show` it never creates one: an update
   * becoming ready in the background must not pop the window in front of someone.
   */
  send(command: AppCommand): void
  /**
   * Forgets a staged update the user dismissed this launch, so a window created later does not
   * replay its notice. A newer staged version is unaffected.
   */
  forgetDismissedUpdate(version: string): void
  ownsSender(sender: unknown): boolean
}

export function createMainWindowController(): MainWindowController {
  let window: BrowserWindow | null = null
  // What the last click asked for. A new window is created hidden and shown on `ready-to-show`, so a
  // toggle that arrives before the page is ready has to be able to cancel that show.
  let visibleRequested = false
  // A staged update outlives the window (#507). Keeping the command means a closed-and-reopened
  // window shows the banner again; there is no other point at which the renderer asks for it.
  let pendingUpdate: AppCommand | null = null

  function open(): BrowserWindow {
    const isNew = window === null

    if (window === null) {
      const created = createMainWindow()

      // The window is closed by its own close button while the app stays alive in the tray; the
      // next show has to create a new one rather than call a destroyed object.
      created.once('closed', () => {
        window = null
      })
      created.once('ready-to-show', () => {
        if (visibleRequested) {
          created.show()
          created.focus()
        }
      })
      // AppKit hides the title bar and the lights in full screen and no CSS media query reports
      // it, so the shell learns the state here and collapses its band (#614).
      created.on('enter-full-screen', () => {
        sendWhenLoaded(created, { type: 'window-state', fullscreen: true })
      })
      created.on('leave-full-screen', () => {
        sendWhenLoaded(created, { type: 'window-state', fullscreen: false })
      })
      // A reload starts the shell over with its default band, while the window stays in whatever
      // native state it was in. Every load therefore gets the current state, not only the two
      // transitions above.
      created.webContents.on('did-finish-load', () => {
        created.webContents.send(APP_COMMAND_CHANNEL, {
          type: 'window-state',
          fullscreen: created.isFullScreen()
        })
      })
      window = created
    }

    visibleRequested = true

    // Only a window that is being created needs the retained update replayed: an existing window
    // already received it, and a dismissed banner must not come back when the window is reshown.
    if (isNew && pendingUpdate !== null) {
      sendWhenLoaded(window, pendingUpdate)
    }

    if (window.isMinimized()) {
      window.restore()
    }

    if (!isNew) {
      // A new window is shown on `ready-to-show`, so the first paint is not an empty rectangle.
      window.show()
      window.focus()
    }

    return window
  }

  return {
    show(command) {
      const current = open()

      if (command !== undefined) {
        sendWhenLoaded(current, command)
      }
    },

    toggle() {
      if (window?.isVisible()) {
        visibleRequested = false
        window.hide()

        return
      }

      open()
    },

    ownsSender(sender) {
      return window !== null && !window.isDestroyed() && window.webContents === sender
    },

    send(command) {
      if (command.type === 'update-ready') {
        pendingUpdate = command
      }

      if (window !== null) {
        sendWhenLoaded(window, command)
      }
    },

    forgetDismissedUpdate(version) {
      if (pendingUpdate?.type === 'update-ready' && pendingUpdate.version === version) {
        pendingUpdate = null
      }
    }
  }
}

/**
 * The window is created and the command sent in the same turn, so the page may not have run yet.
 * `did-finish-load` is the point at which the renderer's modules have executed and `App` has
 * subscribed; sending earlier would be a message nobody heard.
 */
function sendWhenLoaded(window: BrowserWindow, command: AppCommand): void {
  const deliver = (): void => {
    window.webContents.send(APP_COMMAND_CHANNEL, command)
  }

  if (window.webContents.isLoading()) {
    window.webContents.once('did-finish-load', deliver)
  } else {
    deliver()
  }
}

export function createMainWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: 'Duty Tracker',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 18, y: 15 },
    titleBarOverlay: { height: TITLEBAR_HEIGHT },
    backgroundColor: currentWindowCanvas(),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      // The four that matter: the renderer is untrusted code, and only the preload bridge
      // (#487) gives it a way to reach the main process.
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      allowRunningInsecureContent: false,
      experimentalFeatures: false,
      webviewTag: false
    }
  })

  hardenWindow(window)

  const stopPainting = onThemeUpdated((canvas) => {
    if (!window.isDestroyed()) {
      window.setBackgroundColor(canvas)
    }
  })

  window.once('closed', stopPainting)

  void window.loadURL(APP_ENTRY_URL)

  return window
}
