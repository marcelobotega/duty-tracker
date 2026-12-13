import type { BrowserWindow } from 'electron'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { openExternal } = vi.hoisted(() => ({ openExternal: vi.fn(async () => {}) }))

vi.mock('electron', () => ({ shell: { openExternal } }))

// Imported after the mock is in place, because this is the module that imports Electron.
const { hardenWindow } = await import('../../../src/main/platform/security')

interface NavigationEvent {
  preventDefault: ReturnType<typeof vi.fn>
}

type Listener = (event: NavigationEvent, url?: string) => void
type WindowOpenHandler = (details: { url: string }) => { action: string }

class FakeWebContents {
  readonly listeners = new Map<string, Listener>()
  windowOpenHandler: WindowOpenHandler | undefined

  setWindowOpenHandler(handler: WindowOpenHandler): void {
    this.windowOpenHandler = handler
  }

  on(event: string, listener: Listener): void {
    this.listeners.set(event, listener)
  }
}

let webContents: FakeWebContents

function openPopup(url: string): { action: string } | undefined {
  return webContents.windowOpenHandler?.({ url })
}

function navigate(url: string): NavigationEvent {
  const event = { preventDefault: vi.fn() }
  const listener = webContents.listeners.get('will-navigate')

  if (listener === undefined) {
    throw new Error('no will-navigate listener was registered')
  }

  listener(event, url)

  return event
}

beforeEach(() => {
  openExternal.mockClear()
  webContents = new FakeWebContents()
  hardenWindow({ webContents } as unknown as BrowserWindow)
})

describe('hardenWindow', () => {
  it('registers a popup handler and both navigation guards', () => {
    expect(webContents.windowOpenHandler).toBeDefined()
    expect(webContents.listeners.has('will-navigate')).toBe(true)
    expect(webContents.listeners.has('will-attach-webview')).toBe(true)
  })

  it('denies a popup to a browser URL and opens it externally instead', () => {
    expect(openPopup('https://example.com/docs?x=1')).toEqual({ action: 'deny' })
    expect(openExternal).toHaveBeenCalledWith('https://example.com/docs?x=1')
  })

  it.each([
    'javascript:alert(1)',
    'file:///etc/passwd',
    'app://bundle/index.html',
    'not a url'
  ])('denies a %s popup without opening anything', (url) => {
    expect(openPopup(url)).toEqual({ action: 'deny' })
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('allows navigation inside the application origin', () => {
    const event = navigate('app://bundle/index.html#/')

    expect(event.preventDefault).not.toHaveBeenCalled()
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('blocks navigation to a browser URL and opens it externally instead', () => {
    const event = navigate('https://example.com/docs?x=1')

    expect(event.preventDefault).toHaveBeenCalled()
    expect(openExternal).toHaveBeenCalledWith('https://example.com/docs?x=1')
  })

  it.each([
    'javascript:alert(1)',
    'file:///etc/passwd',
    'app://elsewhere/index.html',
    'not a url'
  ])('blocks a %s navigation without opening anything', (url) => {
    const event = navigate(url)

    expect(event.preventDefault).toHaveBeenCalled()
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('blocks a webview from attaching to the window', () => {
    const event = { preventDefault: vi.fn() }
    const listener = webContents.listeners.get('will-attach-webview')

    if (listener === undefined) {
      throw new Error('no will-attach-webview listener was registered')
    }

    listener(event)

    expect(event.preventDefault).toHaveBeenCalled()
  })
})
