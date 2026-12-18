import { shell, type BrowserWindow } from 'electron'
import { externalUrlFor, isInternalUrl } from './navigation-policy'
import { APP_ORIGIN } from './protocol-rules'

/**
 * Closes the ways out of the sandbox that a renderer compromise would otherwise use: popups,
 * top-level navigation to a foreign page, and `<webview>` embedding.
 */
export function hardenWindow(window: BrowserWindow): void {
  window.webContents.setWindowOpenHandler(({ url }) => {
    openExternally(url)

    return { action: 'deny' }
  })

  window.webContents.on('will-navigate', (event, url) => {
    if (isInternalUrl(url, APP_ORIGIN)) {
      return
    }

    event.preventDefault()
    openExternally(url)
  })

  window.webContents.on('will-attach-webview', (event) => {
    event.preventDefault()
  })
}

function openExternally(url: string): void {
  const external = externalUrlFor(url)

  if (external !== null) {
    void shell.openExternal(external)
  }
}
