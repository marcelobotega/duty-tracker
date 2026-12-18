import { beforeEach, describe, expect, it, vi } from 'vitest'

const { nativeTheme } = vi.hoisted(() => {
  const listeners = new Set<() => void>()

  return {
    nativeTheme: {
      themeSource: 'system',
      shouldUseDarkColors: false,
      on: vi.fn((event: string, listener: () => void) => {
        if (event === 'updated') {
          listeners.add(listener)
        }
      }),
      off: vi.fn((event: string, listener: () => void) => {
        if (event === 'updated') {
          listeners.delete(listener)
        }
      }),
      updated() {
        for (const listener of listeners) {
          listener()
        }
      }
    }
  }
})

vi.mock('electron', () => ({ nativeTheme }))

const { applyThemePreference, currentWindowCanvas, onThemeUpdated } = await import(
  '../../../src/main/platform/theme'
)
const { WINDOW_CANVAS } = await import('../../../src/main/platform/window-canvas')

beforeEach(() => {
  nativeTheme.themeSource = 'system'
  nativeTheme.shouldUseDarkColors = false
  nativeTheme.on.mockClear()
  nativeTheme.off.mockClear()
})

describe('the appearance mirror in main', () => {
  it('sets nativeTheme.themeSource from the preference in one call', () => {
    applyThemePreference('dark')

    expect(nativeTheme.themeSource).toBe('dark')
  })

  it('derives the canvas from what nativeTheme resolved, not from the stored string', () => {
    expect(currentWindowCanvas()).toBe(WINDOW_CANVAS.light)

    nativeTheme.shouldUseDarkColors = true

    expect(currentWindowCanvas()).toBe(WINDOW_CANVAS.dark)
  })

  it('repaints with the resolved canvas on every updated event', () => {
    const listener = vi.fn()
    const stop = onThemeUpdated(listener)

    nativeTheme.shouldUseDarkColors = true
    nativeTheme.updated()

    expect(listener).toHaveBeenLastCalledWith(WINDOW_CANVAS.dark)

    nativeTheme.shouldUseDarkColors = false
    nativeTheme.updated()

    expect(listener).toHaveBeenLastCalledWith(WINDOW_CANVAS.light)

    stop()

    expect(nativeTheme.off).toHaveBeenCalledOnce()
  })
})
