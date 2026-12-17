import { clipboard } from 'electron'

/**
 * The one clipboard write the window may ask for: `clipboard:writeText` hands its text through
 * `createHandlers`, so a test can prove the channel without an Electron process.
 */
export function writeClipboardText(text: string): void {
  clipboard.writeText(text)
}
