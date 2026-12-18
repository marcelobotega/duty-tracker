import { userEvent } from 'vitest/browser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { success } from '../renderer/support/mock-bridge'
import {
  buttonNamed,
  EMPTY_PAGE,
  installDefaultBridge,
  mountApp,
  type MountedRenderer
} from './support/renderer'

/**
 * What the happy-dom renderer suites cannot prove: the sheet is a native manual popover, so the
 * browser itself puts it in the top layer, reports the `toggle` event when it leaves again, and
 * closes it on a real Escape key. `support/environment.ts` stubs the API in happy-dom; here there
 * is no shim and no synthetic event.
 */
let mounted: MountedRenderer | undefined

function sheet(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-slot="dialog-content"]')
}

beforeEach(() => {
  installDefaultBridge({ 'onCallPeriods:list': () => success(EMPTY_PAGE) })
})

afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

describe('the period sheet in real Chromium', () => {
  it('opens in the top layer and leaves it on Escape with a native closed toggle event', async () => {
    mounted = await mountApp('/')

    const trigger = buttonNamed('New period')
    expect(trigger).toBeDefined()
    await userEvent.click(trigger!)

    const element = sheet()
    expect(element).not.toBeNull()
    expect(element?.getAttribute('popover')).toBe('manual')
    expect(element?.matches(':popover-open')).toBe(true)

    const states: string[] = []
    element!.addEventListener('toggle', (event) => {
      states.push((event as ToggleEvent).newState)
    })

    await userEvent.keyboard('{Escape}')

    await vi.waitFor(() => {
      expect(sheet()).toBeNull()
    })
    expect(states).toEqual(['closed'])
  })

  it('toggles closed and open again with real pointer and keyboard input', async () => {
    mounted = await mountApp('/')

    await userEvent.click(buttonNamed('New period')!)
    expect(sheet()?.matches(':popover-open')).toBe(true)

    await userEvent.keyboard('{Escape}')
    await vi.waitFor(() => {
      expect(sheet()).toBeNull()
    })

    await userEvent.click(buttonNamed('New period')!)
    expect(sheet()?.matches(':popover-open')).toBe(true)
  })
})
