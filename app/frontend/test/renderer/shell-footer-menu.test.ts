import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import App from '~/App.vue'
import { useSidebar } from '~/composables/useSidebar'
import { appRoutes } from '~/router'
import { appPlugins } from './support/app'
import { HISTORY_PAGE, NOW, PROFILE, RATE_PAGE } from './support/data'
import { SET_UP, installMockBridge, success } from './support/mock-bridge'

/**
 * The sidebar footer's Settings menu (#677): one chrome control under the update notice that opens
 * the four Settings panes upward. The trigger, its tooltip and the menu's glance are this suite's;
 * the menu pattern itself — arrows, typeahead, dismissal — is the part's and is tested upsteam.
 */
const mounted: { unmount: () => void }[] = []

async function mountApp(path = '/') {
  const router = createRouter({ history: createMemoryHistory(), routes: appRoutes })

  await router.push(path)
  await router.isReady()

  const wrapper = mount(App, {
    global: { plugins: appPlugins([router]) },
    attachTo: document.body
  })
  mounted.push(wrapper)

  await flushPromises()

  return { wrapper, router }
}

function trigger(wrapper: Awaited<ReturnType<typeof mountApp>>['wrapper']) {
  return wrapper.get('[data-test="settings-menu-trigger"]')
}

function items(): HTMLElement[] {
  return [...document.body.querySelectorAll<HTMLElement>('[data-slot="menu-item"]')]
}

/** This control's tooltip: the page holds the sidebar toggle's too, and both start hidden. */
function settingsTooltip(): HTMLElement | null {
  return (
    [...document.body.querySelectorAll<HTMLElement>('[data-slot="tooltip-content"]')].find(
      (node) => node.textContent?.trim() === 'Settings'
    ) ?? null
  )
}

beforeEach(() => {
  installMockBridge({
    'setup:status': () => SET_UP,
    'clock:now': () => success(NOW),
    'onCallPeriods:list': () => success(HISTORY_PAGE),
    'profile:get': () => success(PROFILE),
    'compensationRates:list': () => success(RATE_PAGE),
    'theme:get': () => success({ preference: 'system' })
  })
})

afterEach(() => {
  for (const wrapper of mounted.splice(0)) {
    wrapper.unmount()
  }
  useSidebar().reset()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
  window.localStorage.clear()
})

describe('the sidebar footer’s Settings control (#677)', () => {
  it('is one icon-only control pinned at the foot of the sidebar', async () => {
    const { wrapper } = await mountApp()
    const control = trigger(wrapper)

    expect(control.attributes('aria-label')).toBe('Settings')
    expect(control.attributes('aria-haspopup')).toBe('menu')
    expect(control.attributes('aria-expanded')).toBe('false')
    expect(control.text()).toBe('')
    expect(control.find('svg').exists()).toBe(true)
    expect(control.classes()).toEqual(
      expect.arrayContaining(['app-button', 'app-button--ghost', 'app-button--icon'])
    )
    // The footer's only control: the update notice floats at the top right instead.
    expect(control.element.closest('.app-shell__sidebar')).not.toBeNull()
    expect(wrapper.findAll('.app-shell__sidebar [data-test="update-notice"]')).toHaveLength(0)
  })

  it('opens a menu of exactly the four panes, in the sidebar’s order, each with its glyph', async () => {
    const { wrapper } = await mountApp()

    await trigger(wrapper).trigger('click')
    await flushPromises()

    expect(trigger(wrapper).attributes('aria-expanded')).toBe('true')
    expect(items().map((item) => item.textContent?.trim())).toEqual([
      'Profile',
      'Allowance',
      'Calendar feed',
      'Data'
    ])
    expect(items().every((item) => item.querySelector('svg') !== null)).toBe(true)
  })
})

describe('the menu is a shortcut into Settings (#677)', () => {
  it('navigates to the chunked pane, closes, and leaves focus off the trigger', async () => {
    const { wrapper, router } = await mountApp()

    await trigger(wrapper).trigger('click')
    await flushPromises()

    items().find((item) => item.textContent?.trim() === 'Calendar feed')?.click()
    await flushPromises()

    expect(router.currentRoute.value.name).toBe('settings-feed')
    expect(items()).toHaveLength(0)
    expect(document.activeElement).not.toBe(trigger(wrapper).element)
  })

  it('marks the current pane and re-choosing it only closes the menu', async () => {
    const { wrapper, router } = await mountApp('/settings/data')

    await trigger(wrapper).trigger('click')
    await flushPromises()

    const data = items().find((item) => item.textContent?.trim() === 'Data')
    expect(data?.getAttribute('aria-current')).toBe('true')
    expect(
      items()
        .filter((item) => item.getAttribute('aria-current') === 'true')
        .map((item) => item.textContent?.trim())
    ).toEqual(['Data'])

    const before = router.currentRoute.value.fullPath
    data?.click()
    await flushPromises()

    expect(items()).toHaveLength(0)
    expect(router.currentRoute.value.fullPath).toBe(before)
  })

  it('returns focus to the trigger on Escape', async () => {
    const { wrapper } = await mountApp()

    await trigger(wrapper).trigger('click')
    await flushPromises()

    const content = document.body.querySelector<HTMLElement>('[data-slot="menu-content"]')
    content?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    )
    await flushPromises()

    expect(items()).toHaveLength(0)
    expect(document.activeElement).toBe(trigger(wrapper).element)
  })

  it('closes on an outside press', async () => {
    const { wrapper } = await mountApp()

    await trigger(wrapper).trigger('click')
    await flushPromises()
    expect(items()).toHaveLength(4)

    document.body.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, button: 0 })
    )
    document.body.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }))
    await flushPromises()

    expect(items()).toHaveLength(0)
  })

  it('is the same control in the Settings sidebar and in the 64 px rail', async () => {
    const settings = await mountApp('/settings/profile')

    expect(trigger(settings.wrapper).attributes('aria-label')).toBe('Settings')
    expect(settings.wrapper.findAll('[data-test="settings-menu-trigger"]')).toHaveLength(1)

    for (const wrapper of mounted.splice(0)) {
      wrapper.unmount()
    }

    const railQuery = { matches: true, media: '(max-width: 1079px)' }
    vi.stubGlobal('matchMedia', () => ({
      ...railQuery,
      addEventListener: () => {},
      removeEventListener: () => {}
    }))

    const { wrapper } = await mountApp()

    expect(trigger(wrapper).attributes('aria-label')).toBe('Settings')
    expect(wrapper.get('.app-shell').attributes('style')).toContain('--sidebar-width: 64px')
  })

  it('closes with the docked sidebar and holds through a peek', async () => {
    vi.useFakeTimers()
    const { wrapper } = await mountApp()
    const sidebar = useSidebar()

    await trigger(wrapper).trigger('click')
    await flushPromises()
    expect(items()).toHaveLength(4)

    // Hiding the sidebar takes the anchor with it, so the menu cannot hover over the workspace.
    await wrapper.get('[data-test="sidebar-collapse"]').trigger('click')
    await flushPromises()
    expect(sidebar.visible.value).toBe(false)
    expect(items()).toHaveLength(0)

    // A peek floats the same footer back without docking it; the menu opens over the workspace and
    // the peek stays a peek.
    await wrapper.get('[data-test="sidebar-expand"]').trigger('pointerenter')
    await vi.advanceTimersByTimeAsync(180)
    expect(sidebar.peekMode.value).toBe('button')

    await trigger(wrapper).trigger('click')
    await flushPromises()
    expect(items()).toHaveLength(4)
    expect(sidebar.visible.value).toBe(false)

    // Dropping the peek (a route change does it, as does a press outside) takes the anchor away.
    sidebar.clearPeek()
    await flushPromises()
    expect(items()).toHaveLength(0)
  })
})

describe('the footer control’s tooltip and entry (#677)', () => {
  it('names itself after a 180 ms hover, faster than the title-bar toggle', async () => {
    vi.useFakeTimers()
    const { wrapper } = await mountApp()

    // The toggle's tooltip is already in the page; this one answers to `Settings` and starts hidden.
    expect(settingsTooltip()?.hasAttribute('hidden')).toBe(true)

    await trigger(wrapper).trigger('pointerenter')
    await vi.advanceTimersByTimeAsync(170)
    expect(settingsTooltip()?.hasAttribute('hidden')).toBe(true)

    await vi.advanceTimersByTimeAsync(20)
    expect(settingsTooltip()?.hasAttribute('hidden')).toBe(false)
  })

  it('hides the tooltip while its menu is open', async () => {
    vi.useFakeTimers()
    const { wrapper } = await mountApp()
    const control = trigger(wrapper)

    await control.trigger('pointerenter')
    await vi.advanceTimersByTimeAsync(200)
    expect(settingsTooltip()?.hasAttribute('hidden')).toBe(false)

    await control.trigger('click')
    await flushPromises()
    await control.trigger('pointerenter')
    await vi.advanceTimersByTimeAsync(200)

    expect(settingsTooltip()?.hasAttribute('hidden')).toBe(true)
  })

  it('suppresses the hover wash while the popup rises, until the pointer moves', async () => {
    const { wrapper } = await mountApp()

    await trigger(wrapper).trigger('click')
    await flushPromises()

    const content = document.body.querySelector<HTMLElement>('[data-slot="menu-content"]')
    expect(content?.hasAttribute('data-entering')).toBe(true)

    const move = new PointerEvent('pointermove', { bubbles: true })
    Object.defineProperty(move, 'movementX', { value: 4 })
    content?.dispatchEvent(move)
    await flushPromises()

    expect(content?.hasAttribute('data-entering')).toBe(false)
  })
})
