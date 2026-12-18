import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CurrentOnCall } from '../../../src/main/usecase/on-call-period'

class FakeTray {
  static instances: FakeTray[] = []

  readonly handlers = new Map<string, () => void>()
  toolTip: string | undefined
  contextMenu: unknown
  popped: unknown
  destroyed = false

  constructor(
    readonly image: unknown,
    readonly guid: string | undefined
  ) {
    FakeTray.instances.push(this)
  }

  on(event: string, listener: () => void): this {
    this.handlers.set(event, listener)

    return this
  }

  setToolTip(text: string): void {
    this.toolTip = text
  }

  setContextMenu(menu: unknown): void {
    this.contextMenu = menu
  }

  popUpContextMenu(menu: unknown): void {
    this.popped = menu
  }

  destroy(): void {
    this.destroyed = true
  }
}

const { createFromPath, buildFromTemplate, setTemplateImage } = vi.hoisted(() => ({
  createFromPath: vi.fn((path: string) => ({ path, setTemplateImage })),
  buildFromTemplate: vi.fn((template: unknown) => ({ template })),
  setTemplateImage: vi.fn()
}))

vi.mock('electron', () => ({
  app: { isPackaged: false, getAppPath: () => '/checked-out/app' },
  Menu: { buildFromTemplate },
  Tray: FakeTray,
  nativeImage: { createFromPath }
}))

const { TRAY_ID, createAppTray, packagedTrayIconPath, checkoutTrayIconPath } =
  await import('../../../src/main/platform/tray')

const PERIOD = {
  id: 7,
  startDateTime: '2026-01-05T14:00',
  endDateTime: '2026-01-12T14:00',
  createdAt: '2026-01-01T10:00'
}

function options(current: CurrentOnCall = { status: 'active', period: PERIOD }) {
  return {
    readCurrent: vi.fn(() => current),
    actions: {
      openApp: vi.fn(),
      logIncident: vi.fn(),
      report: vi.fn(),
      checkForUpdates: vi.fn(),
      quit: vi.fn()
    },
    toggleWindow: vi.fn()
  }
}

function platform(name: NodeJS.Platform): void {
  vi.spyOn(process, 'platform', 'get').mockReturnValue(name)
}

beforeEach(() => {
  FakeTray.instances = []
  vi.clearAllMocks()
  vi.useFakeTimers()
  // The macOS branch is the default shape of these tests; the suites that exercise the installed
  // context menu override it.
  platform('darwin')
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('the tray icon', () => {
  it('loads the template image with a stable autosave identifier', () => {
    createAppTray(options())

    const [tray] = FakeTray.instances

    expect(tray?.guid).toBe(TRAY_ID)
    // macOS remembers the status item's position by this name, so a fresh GUID each launch would
    // lose it.
    expect(TRAY_ID).toMatch(/^[0-9a-f-]{36}$/)
    expect(setTemplateImage).toHaveBeenCalledWith(true)
    expect(createFromPath).toHaveBeenCalledWith(
      '/checked-out/app/resources/tray/dutyTemplate.png'
    )
  })

  it('finds the packaged icon beside the app resources', () => {
    expect(packagedTrayIconPath('/Applications/Duty Tracker.app/Contents/Resources')).toBe(
      '/Applications/Duty Tracker.app/Contents/Resources/tray/dutyTemplate.png'
    )
  })

  it('finds the checkout icon under the app root', () => {
    expect(checkoutTrayIconPath('/app')).toBe('/app/resources/tray/dutyTemplate.png')
  })

  it('shows the status as a tooltip and refreshes it every minute', () => {
    const trayOptions = options()
    createAppTray(trayOptions)

    expect(FakeTray.instances[0]?.toolTip).toBe('Duty Tracker — On call until 12 Jan 14:00')

    vi.advanceTimersByTime(60_000)

    expect(trayOptions.readCurrent).toHaveBeenCalledTimes(2)
  })

  it('toggles the window on a left click', () => {
    const trayOptions = options()
    createAppTray(trayOptions)

    FakeTray.instances[0]?.handlers.get('click')?.()

    expect(trayOptions.toggleWindow).toHaveBeenCalledOnce()
  })
})

describe('the tray menu on macOS', () => {
  beforeEach(() => {
    platform('darwin')
  })

  it('leaves the left click alone: no context menu is installed', () => {
    createAppTray(options())

    expect(FakeTray.instances[0]?.contextMenu).toBeUndefined()
  })

  it('builds the menu when it is asked for, so it cannot be stale', () => {
    const trayOptions = options()
    createAppTray(trayOptions)

    FakeTray.instances[0]?.handlers.get('right-click')?.()

    expect(trayOptions.readCurrent).toHaveBeenCalledTimes(2)
    expect(FakeTray.instances[0]?.popped).toMatchObject({
      template: expect.arrayContaining([expect.objectContaining({ label: 'Log incident' })])
    })
  })
})

describe('the tray menu elsewhere', () => {
  beforeEach(() => {
    platform('linux')
  })

  it('installs the context menu Electron opens on right-click, and refreshes it', () => {
    createAppTray(options())

    expect(FakeTray.instances[0]?.contextMenu).toBeDefined()

    vi.advanceTimersByTime(60_000)

    expect(buildFromTemplate).toHaveBeenCalledTimes(2)
  })
})

describe('destroying the tray', () => {
  it('removes the icon and stops the refresh timer', () => {
    const tray = createAppTray(options())

    tray.destroy()
    vi.advanceTimersByTime(120_000)

    expect(FakeTray.instances[0]?.destroyed).toBe(true)
    expect(buildFromTemplate).not.toHaveBeenCalled()
  })

  it('destroys a half-built icon when its setup throws, and rethrows', () => {
    const trayOptions = options()
    trayOptions.readCurrent.mockImplementation(() => {
      throw new Error('the store is gone')
    })

    expect(() => createAppTray(trayOptions)).toThrow('the store is gone')
    expect(FakeTray.instances[0]?.destroyed).toBe(true)
  })
})
