import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  fakeApp,
  openStore,
  createAppTray,
  trayDestroy,
  showWindow,
  toggleWindow,
  installApplicationMenu,
  showErrorBox,
  updateChecker,
  openExternal,
  applyThemePreference,
  readTheme
} = vi.hoisted(() => {
  const listeners = new Map<string, ((...args: never[]) => void)[]>()

  const readTheme = vi.fn(() => 'system')
  const readAutoUpdate = vi.fn(() => true)
  const openExternal = vi.fn(async () => {})

    const app = {
      isPackaged: false,
      paths: new Map([['userData', '/tmp/duty-tracker-test']]),
      requestSingleInstanceLock: () => true,
      getPath: (name: string) => (name === 'userData' ? '/tmp/duty-tracker-test' : '/tmp'),
      whenReady: async () => {},
      quit: vi.fn(),
      on: vi.fn((event: string, listener: (...args: never[]) => void) => {
        listeners.set(event, [...(listeners.get(event) ?? []), listener])
      }),
      once: vi.fn((event: string, listener: (...args: never[]) => void) => {
        const wrapped = (...args: never[]) => {
          listeners.set(
            event,
            (listeners.get(event) ?? []).filter((registered) => registered !== wrapped)
          )
          listener(...args)
        }

        listeners.set(event, [...(listeners.get(event) ?? []), wrapped])
      }),
      emit: vi.fn((event: string) => {
        for (const listener of [...(listeners.get(event) ?? [])]) {
          listener()
        }
      }),
      removeAllListeners: vi.fn(() => {
        listeners.clear()
      })
    }

    return {
      fakeApp: app,
      openStore: vi.fn(() => ({
        periods: { findAll: () => [] },
        settings: { readTheme, readAutoUpdate },
        close: vi.fn()
      })),
      createAppTray: vi.fn(),
      trayDestroy: vi.fn(),
      showWindow: vi.fn(),
      toggleWindow: vi.fn(),
      installApplicationMenu: vi.fn<
        (_options: unknown) => { reportSidebarState: (open: boolean | null) => void }
      >(() => ({ reportSidebarState: vi.fn() })),
      showErrorBox: vi.fn(),
      updateChecker: {
        check: vi.fn(),
        restart: vi.fn(),
        start: vi.fn(),
        dispose: vi.fn()
      },
      openExternal,
      applyThemePreference: vi.fn(),
      readTheme,
      readAutoUpdate
    }
  })
vi.mock('electron', () => ({
  app: fakeApp,
  dialog: { showErrorBox, showMessageBox: vi.fn(async () => ({ response: 0 })) },
  shell: { openExternal }
}))

vi.mock('../../../src/main/store', () => ({ openStore }))
vi.mock('../../../src/main/gateway/calendar-feed', () => ({
  createHttpCalendarFeedGateway: vi.fn(() => ({}))
}))
vi.mock('../../../src/main/ipc', () => ({ registerOperations: vi.fn() }))
vi.mock('../../../src/main/ipc/handlers', () => ({ createHandlers: vi.fn(() => ({})) }))
vi.mock('../../../src/main/platform/application-menu', () => ({ installApplicationMenu }))
vi.mock('../../../src/main/platform/ipc', () => ({ electronRegistrar: vi.fn(() => ({})) }))
vi.mock('../../../src/main/platform/permissions', () => ({ denyPermissions: vi.fn() }))
vi.mock('../../../src/main/platform/protocol', () => ({
  registerAppProtocol: vi.fn(),
  registerAppScheme: vi.fn()
}))
vi.mock('../../../src/main/platform/tray', () => ({ createAppTray }))
vi.mock('../../../src/main/platform/theme', () => ({ applyThemePreference }))
vi.mock('../../../src/main/platform/updates', () => ({
  createPlatformUpdateChecker: () => updateChecker
}))
vi.mock('../../../src/main/platform/window', () => ({
  createMainWindowController: () => ({
    show: showWindow,
    toggle: toggleWindow,
    forgetDismissedUpdate: vi.fn()
  })
}))

const { start } = await import('../../../src/main/platform/app')

/** `start()` wires the app in a promise callback, so the test has to let that turn run. */
async function started(): Promise<void> {
  start()
  await vi.waitFor(() => expect(showWindow).toHaveBeenCalled())
}

beforeEach(() => {
  vi.clearAllMocks()
  readTheme.mockReturnValue('system')
  fakeApp.removeAllListeners()
  createAppTray.mockReturnValue({ refresh: vi.fn(), destroy: trayDestroy })
  openExternal.mockResolvedValue(undefined)
})

describe('start()', () => {
  it('reads and applies the stored theme before the window is shown', async () => {
    readTheme.mockReturnValue('dark')

    await started()

    expect(readTheme).toHaveBeenCalledOnce()
    expect(applyThemePreference).toHaveBeenCalledWith('dark')
    expect(applyThemePreference.mock.invocationCallOrder[0]).toBeLessThan(
      showWindow.mock.invocationCallOrder[0]!
    )
  })

  it('creates the tray and shows the window once the store is open', async () => {
    await started()

    expect(createAppTray).toHaveBeenCalledOnce()
    expect(installApplicationMenu).toHaveBeenCalledOnce()
    expect(showWindow).toHaveBeenCalledOnce()
  })

  it('hands the tray the current period, the window toggle and the menu actions', async () => {
    await started()

    const options = createAppTray.mock.calls[0]?.[0] as {
      readCurrent: () => unknown
      toggleWindow: () => void
      actions: Record<string, (...args: never[]) => void>
    }

    expect(options.readCurrent()).toEqual({ status: 'none', period: null })

    options.toggleWindow()
    expect(toggleWindow).toHaveBeenCalledOnce()

    options.actions.openApp?.()
    expect(showWindow).toHaveBeenCalledWith()

    options.actions.logIncident?.(7 as never)
    expect(showWindow).toHaveBeenCalledWith({ type: 'log-incident', periodId: 7 })
  })

  it('hands the application menu a command path through the window controller', async () => {
    await started()

    const options = installApplicationMenu.mock.calls[0]?.[0] as {
      show: (command: { type: 'new-period' }) => void
    }

    options.show({ type: 'new-period' })

    expect(showWindow).toHaveBeenCalledWith({ type: 'new-period' })
  })

  it('keeps running when the last window closes while a tray exists', async () => {
    await started()

    fakeApp.emit('window-all-closed')

    expect(fakeApp.quit).not.toHaveBeenCalled()
  })

  it('quits when the platform refused the tray and the last window closed', async () => {
    createAppTray.mockImplementation(() => {
      throw new Error('no status bar here')
    })
    vi.spyOn(console, 'error').mockImplementation(() => {})

    await started()

    fakeApp.emit('window-all-closed')

    expect(fakeApp.quit).toHaveBeenCalled()
  })

  it('starts the updater’s launch check once the window is up', async () => {
    await started()

    expect(updateChecker.start).toHaveBeenCalledOnce()
  })

  it('destroys the tray, stops the updater and closes the store on quit', async () => {
    await started()

    fakeApp.emit('will-quit')

    expect(trayDestroy).toHaveBeenCalledOnce()
    expect(updateChecker.dispose).toHaveBeenCalledOnce()
    expect(openStore.mock.results[0]?.value.close).toHaveBeenCalledOnce()
  })

  it('brings the window forward when the app is activated or launched twice', async () => {
    await started()
    showWindow.mockClear()

    fakeApp.emit('activate')
    fakeApp.emit('second-instance')

    expect(showWindow).toHaveBeenCalledTimes(2)
  })
})
