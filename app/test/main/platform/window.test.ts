import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'

class FakeWindow {
  static instances: FakeWindow[] = []
  static loadingNext = false
  static options: unknown

  visible = false
  focused = false
  minimized = false
  destroyed = false
  loading = false
  fullScreen = false
  background: string | undefined
  readonly sent: unknown[] = []
  readonly handlers = new Map<string, () => void>()
  readonly webContents = {
    setWindowOpenHandler: vi.fn(),
    on: (event: string, listener: () => void) => {
      this.handlers.set(`webContents:on:${event}`, listener)
    },
    once: (event: string, listener: () => void) => {
      this.handlers.set(`webContents:${event}`, listener)
    },
    isLoading: () => this.loading,
    send: (_channel: string, payload: unknown) => {
      this.sent.push(payload)
    }
  }

  constructor(options: { backgroundColor?: string } = {}) {
    FakeWindow.options = options
    this.background = options.backgroundColor
    this.loading = FakeWindow.loadingNext
    FakeWindow.instances.push(this)
  }

  once(event: string, listener: () => void): this {
    this.handlers.set(event, listener)

    return this
  }

  on(event: string, listener: () => void): this {
    this.handlers.set(event, listener)

    return this
  }

  isVisible(): boolean {
    return this.visible
  }

  isFocused(): boolean {
    return this.focused
  }

  isMinimized(): boolean {
    return this.minimized
  }

  isDestroyed(): boolean {
    return this.destroyed
  }

  isFullScreen(): boolean {
    return this.fullScreen
  }

  setBackgroundColor(color: string): void {
    this.background = color
  }

  show(): void {
    this.visible = true
    this.focused = true
  }

  focus(): void {
    this.focused = true
  }

  restore(): void {
    this.minimized = false
  }

  hide(): void {
    this.visible = false
    this.focused = false
  }

  async loadURL(): Promise<void> {}

  close(): void {
    this.destroyed = true
    this.handlers.get('closed')?.()
  }
}

const { nativeTheme } = vi.hoisted(() => {
  const listeners = new Set<() => void>()

  return {
    nativeTheme: {
      themeSource: 'system',
      shouldUseDarkColors: false,
      on: (_event: string, listener: () => void) => {
        listeners.add(listener)
      },
      off: (_event: string, listener: () => void) => {
        listeners.delete(listener)
      },
      updated() {
        for (const listener of listeners) {
          listener()
        }
      }
    }
  }
})

vi.mock('electron', () => ({
  BrowserWindow: FakeWindow,
  nativeTheme,
  shell: { openExternal: vi.fn(async () => {}) }
}))

vi.mock('../../../src/main/platform/security', () => ({ hardenWindow: vi.fn() }))

const { createMainWindowController } = await import('../../../src/main/platform/window')
const { WINDOW_CANVAS } = await import('../../../src/main/platform/window-canvas')
const { TITLEBAR_HEIGHT } = await import('../../../src/contract/window')

interface WindowOptions {
  titleBarStyle?: string
  titleBarOverlay?: { height: number }
  trafficLightPosition?: unknown
  vibrancy?: unknown
  transparent?: unknown
  visualEffectState?: unknown
  backgroundColor?: string
}

function createdOptions(): WindowOptions {
  return FakeWindow.options as WindowOptions
}

beforeEach(() => {
  FakeWindow.instances = []
  FakeWindow.loadingNext = false
  FakeWindow.options = undefined
  nativeTheme.themeSource = 'system'
  nativeTheme.shouldUseDarkColors = false
})

describe('the main window controller', () => {
  it('creates the window and shows it when the page is ready', () => {
    const controller = createMainWindowController()

    controller.show()

    expect(FakeWindow.instances).toHaveLength(1)

    FakeWindow.instances[0]?.handlers.get('ready-to-show')?.()

    expect(FakeWindow.instances[0]?.visible).toBe(true)
    expect(FakeWindow.instances[0]?.focused).toBe(true)
  })

  it('reuses the window it already has', () => {
    const controller = createMainWindowController()

    controller.show()
    controller.show()

    expect(FakeWindow.instances).toHaveLength(1)
  })

  it('hides a visible window on toggle', () => {
    const controller = createMainWindowController()

    controller.show()
    FakeWindow.instances[0]?.handlers.get('ready-to-show')?.()
    controller.toggle()

    expect(FakeWindow.instances[0]?.visible).toBe(false)
  })

  it('brings a hidden window forward instead of hiding it', () => {
    const controller = createMainWindowController()

    controller.show()
    FakeWindow.instances[0]?.handlers.get('ready-to-show')?.()
    FakeWindow.instances[0]?.hide()
    controller.toggle()

    expect(FakeWindow.instances[0]?.visible).toBe(true)
    expect(FakeWindow.instances[0]?.focused).toBe(true)
  })

  it('creates a fresh window after the last one was closed', () => {
    const controller = createMainWindowController()

    controller.show()
    FakeWindow.instances[0]?.handlers.get('ready-to-show')?.()
    FakeWindow.instances[0]?.close()
    controller.show()
    FakeWindow.instances[1]?.handlers.get('ready-to-show')?.()

    expect(FakeWindow.instances).toHaveLength(2)
    expect(FakeWindow.instances[1]?.visible).toBe(true)
  })

  it('does not show a window the user hid before it was ready', () => {
    const controller = createMainWindowController()

    controller.show()
    // Visible is false until `ready-to-show`, so this goes through `open`; then the user hides.
    FakeWindow.instances[0]?.handlers.get('ready-to-show')?.()
    controller.toggle()
    FakeWindow.instances[0]?.handlers.get('ready-to-show')?.()

    expect(FakeWindow.instances[0]?.visible).toBe(false)
  })

  it('delivers a command to a loaded page immediately', () => {
    const controller = createMainWindowController()

    controller.show({ type: 'log-incident', periodId: 7 })

    expect(FakeWindow.instances[0]?.sent).toEqual([{ type: 'log-incident', periodId: 7 }])
  })

  it('waits for the page to load before delivering a command to a new window', () => {
    FakeWindow.loadingNext = true

    const controller = createMainWindowController()

    controller.show({ type: 'open-report', periodId: 3 })

    const window = FakeWindow.instances[0]

    if (window === undefined) {
      throw new Error('no window was created')
    }

    expect(window.sent).toEqual([])

    window.handlers.get('webContents:did-finish-load')?.()

    expect(window.sent).toEqual([{ type: 'open-report', periodId: 3 }])
  })

  it('re-sends the native full-screen state after every page load (#614)', () => {
    const controller = createMainWindowController()

    controller.show()

    const window = FakeWindow.instances[0]

    if (window === undefined) {
      throw new Error('no window was created')
    }

    window.fullScreen = true
    window.handlers.get('webContents:on:did-finish-load')?.()
    // A reload keeps the native state, so the shell restores its collapsed band from here.
    window.handlers.get('webContents:on:did-finish-load')?.()

    expect(window.sent).toEqual([
      { type: 'window-state', fullscreen: true },
      { type: 'window-state', fullscreen: true }
    ])
  })

  it('tells the shell when the window enters and leaves full screen (#614)', () => {
    const controller = createMainWindowController()

    controller.show()

    const window = FakeWindow.instances[0]

    if (window === undefined) {
      throw new Error('no window was created')
    }

    window.handlers.get('enter-full-screen')?.()
    window.handlers.get('leave-full-screen')?.()

    expect(window.sent).toEqual([
      { type: 'window-state', fullscreen: true },
      { type: 'window-state', fullscreen: false }
    ])
  })
})

describe('the commands main sends on its own (#507)', () => {
  it('does not create a window just because an update became ready', () => {
    const controller = createMainWindowController()

    controller.send({ type: 'update-ready', version: '1.1.0' })

    expect(FakeWindow.instances).toHaveLength(0)
  })

  it('delivers a staged update to the window when one opens, so the banner survives a close', () => {
    const controller = createMainWindowController()

    controller.send({ type: 'update-ready', version: '1.1.0' })
    controller.show()

    expect(FakeWindow.instances[0]?.sent).toContainEqual({ type: 'update-ready', version: '1.1.0' })
  })

  it('does not replay a dismissed update to a window created later in the same launch', () => {
    const controller = createMainWindowController()

    controller.send({ type: 'update-ready', version: '1.1.0' })
    controller.forgetDismissedUpdate('1.1.0')
    controller.show()

    expect(FakeWindow.instances[0]?.sent).toEqual([])
  })

  it('keeps replaying an update whose version was not the dismissed one', () => {
    const controller = createMainWindowController()

    controller.send({ type: 'update-ready', version: '1.1.0' })
    controller.forgetDismissedUpdate('1.2.0')
    controller.show()

    expect(FakeWindow.instances[0]?.sent).toContainEqual({ type: 'update-ready', version: '1.1.0' })
  })

  it('does not replay a dismissed update when an existing window is simply reshown', () => {
    const controller = createMainWindowController()

    controller.show()
    controller.send({ type: 'update-ready', version: '1.1.0' })
    controller.toggle()
    controller.toggle()

    expect(FakeWindow.instances[0]?.sent).toEqual([{ type: 'update-ready', version: '1.1.0' }])
  })
})

describe('the window canvas follows the resolved scheme (#597)', () => {
  it('paints the light canvas on a light launch', () => {
    createMainWindowController().show()

    expect(FakeWindow.instances[0]?.background).toBe(WINDOW_CANVAS.light)
  })

  it('paints dark before the window is shown, so a stored dark never flashes white', () => {
    nativeTheme.shouldUseDarkColors = true

    const controller = createMainWindowController()

    controller.show()

    expect(FakeWindow.instances[0]?.background).toBe(WINDOW_CANVAS.dark)
  })

  it('repaints the existing window when nativeTheme updates', () => {
    const controller = createMainWindowController()

    controller.show()

    nativeTheme.shouldUseDarkColors = true
    nativeTheme.updated()

    expect(FakeWindow.instances[0]?.background).toBe(WINDOW_CANVAS.dark)
  })
})

// `TITLEBAR_HEIGHT` lives in `contract/` so a test can read it without Electron; this suite reads the
// stylesheet it must agree with from the Node project, because the renderer has no filesystem.
describe('the window chrome (#608)', () => {
  it('opens as hiddenInset with an overlay at the shared band height', () => {
    createMainWindowController().show()

    const options = createdOptions()

    expect(options.titleBarStyle).toBe('hiddenInset')
    expect(options.titleBarOverlay).toEqual({ height: TITLEBAR_HEIGHT })
    expect(options.trafficLightPosition).toEqual({ x: 18, y: 15 })
  })

  it('owns only its own window as a sidebar-state sender (#675)', () => {
    const controller = createMainWindowController()

    expect(controller.ownsSender({})).toBe(false)

    controller.show()

    const created = FakeWindow.instances.at(-1)

    expect(created).toBeDefined()
    expect(controller.ownsSender(created?.webContents)).toBe(true)
    expect(controller.ownsSender({})).toBe(false)
  })

  it('shares the band height with the stylesheet', () => {
    const tokens = readFileSync(
      new URL('../../../src/renderer/src/assets/css/tokens.css', import.meta.url),
      'utf8'
    )

    expect(tokens).toMatch(new RegExp(`--titlebar-height:\\s*${TITLEBAR_HEIGHT}px`))
  })

  it('refuses vibrancy, transparency and visualEffectState', () => {
    createMainWindowController().show()

    const options = createdOptions()

    // A blend puts the wallpaper behind a dense table, so no contrast pair can be asserted.
    expect(options.vibrancy).toBeUndefined()
    expect(options.transparent).toBeUndefined()
    expect(options.visualEffectState).toBeUndefined()
  })
})
