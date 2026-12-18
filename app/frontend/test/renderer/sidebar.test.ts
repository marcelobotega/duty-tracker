import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import App from '~/App.vue'
import {
  clampSidebarWidth,
  sidebarWidthForKey,
  useSidebar
} from '~/composables/useSidebar'
import { appRoutes } from '~/router'
import { appPlugins } from './support/app'
import { HISTORY_PAGE, NOW, PROFILE, RATE_PAGE } from './support/data'
import { SET_UP, installMockBridge, success } from './support/mock-bridge'

const sidebarReports = vi.fn<(payload: unknown) => ReturnType<typeof success>>()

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

beforeEach(() => {
  sidebarReports.mockClear()
  sidebarReports.mockImplementation(() => success(undefined))
  installMockBridge({
    'setup:status': () => SET_UP,
    'clock:now': () => success(NOW),
    'onCallPeriods:list': () => success(HISTORY_PAGE),
    'profile:get': () => success(PROFILE),
    'compensationRates:list': () => success(RATE_PAGE),
    'theme:get': () => success({ preference: 'system' }),
    'sidebar:set': (payload) => sidebarReports(payload)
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

describe('sidebar width (#675)', () => {
  it('clamps to the 180–320 range, rounded', () => {
    expect(clampSidebarWidth(100)).toBe(180)
    expect(clampSidebarWidth(500)).toBe(320)
    expect(clampSidebarWidth(213.6)).toBe(214)
    expect(clampSidebarWidth(220)).toBe(220)
  })

  it('steps by arrow keys, swaps in RTL, and answers Home/End', () => {
    expect(sidebarWidthForKey(220, 'ArrowRight', false)).toBe(236)
    expect(sidebarWidthForKey(220, 'ArrowLeft', false)).toBe(204)
    expect(sidebarWidthForKey(220, 'ArrowRight', true)).toBe(204)
    expect(sidebarWidthForKey(220, 'ArrowLeft', true)).toBe(236)
    // A vertical slider also answers Up/Down, unaffected by RTL.
    expect(sidebarWidthForKey(220, 'ArrowUp', false)).toBe(236)
    expect(sidebarWidthForKey(220, 'ArrowDown', false)).toBe(204)
    expect(sidebarWidthForKey(220, 'ArrowUp', true)).toBe(236)
    expect(sidebarWidthForKey(220, 'ArrowDown', true)).toBe(204)
    expect(sidebarWidthForKey(220, 'Home', false)).toBe(180)
    expect(sidebarWidthForKey(220, 'End', false)).toBe(320)
    expect(sidebarWidthForKey(220, 'x', false)).toBeUndefined()
  })
})

describe('the title-bar toggle (#675)', () => {
  it('sits in the band naming the action, expanded state and shortcut', async () => {
    const { wrapper } = await mountApp()
    const toggle = wrapper.get('[data-test="sidebar-collapse"]')

    expect(toggle.attributes('aria-expanded')).toBe('true')
    expect(toggle.attributes('aria-controls')).toBe('app-sidebar')
    expect(toggle.attributes('aria-label')).toBe('Hide sidebar')
    expect(toggle.attributes('aria-keyshortcuts')).toBe('Control+Meta+S')
    expect(wrapper.get('#app-sidebar').attributes('inert')).toBeUndefined()
  })

  it('hides the sidebar inert and brings it back', async () => {
    const { wrapper } = await mountApp()

    await wrapper.get('[data-test="sidebar-collapse"]').trigger('click')

    const toggle = wrapper.get('[data-test="sidebar-expand"]')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(toggle.attributes('aria-label')).toBe('Show sidebar')
    expect(wrapper.get('#app-sidebar').attributes('inert')).toBeDefined()
    expect(wrapper.get('.app-shell').classes()).toContain('app-shell--sidebar-hidden')
    expect(sidebarReports).toHaveBeenLastCalledWith({ open: false })

    await toggle.trigger('click')

    expect(wrapper.get('[data-test="sidebar-collapse"]').attributes('aria-expanded')).toBe('true')
    expect(wrapper.get('#app-sidebar').attributes('inert')).toBeUndefined()
    expect(sidebarReports).toHaveBeenLastCalledWith({ open: true })
  })

  it('toggles the Settings navigation like any other sidebar content', async () => {
    const { wrapper } = await mountApp('/settings/profile')
    await flushPromises()

    expect(sidebarReports).toHaveBeenLastCalledWith({ open: true })
    expect(wrapper.find('[data-test="sidebar-collapse"]').exists()).toBe(true)
    expect(wrapper.find('nav[aria-label="Settings"]').exists()).toBe(true)

    await wrapper.get('[data-test="sidebar-collapse"]').trigger('click')
    await flushPromises()

    expect(sidebarReports).toHaveBeenLastCalledWith({ open: false })
    expect(wrapper.get('#app-sidebar').attributes('inert')).toBeDefined()
    // The nav is still the sidebar's content, so it is hidden with it rather than replaced.
    expect(wrapper.find('#app-sidebar nav[aria-label="Settings"]').exists()).toBe(true)

    await wrapper.get('[data-test="sidebar-expand"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('#app-sidebar').attributes('inert')).toBeUndefined()
    expect(sidebarReports).toHaveBeenLastCalledWith({ open: true })
  })

  it('peeks the Settings navigation back into view while it is hidden', async () => {
    vi.useFakeTimers()
    const { wrapper } = await mountApp('/settings/allowance')
    const { visible } = useSidebar()

    await wrapper.get('[data-test="sidebar-collapse"]').trigger('click')
    expect(visible.value).toBe(false)

    await wrapper.get('[data-test="sidebar-expand"]').trigger('pointerenter')
    await vi.advanceTimersByTimeAsync(180)

    const sidebar = wrapper.get('#app-sidebar')

    expect(sidebar.attributes('inert')).toBeUndefined()
    expect(visible.value).toBe(false)
    expect(sidebar.get('nav[aria-label="Settings"]').text()).toContain('Allowance')
  })

  it('peeks on a rested hover over the toggle without undocking', async () => {
    vi.useFakeTimers()
    const { wrapper } = await mountApp()
    const { visible } = useSidebar()

    await wrapper.get('[data-test="sidebar-collapse"]').trigger('click')
    expect(visible.value).toBe(false)

    await wrapper.get('[data-test="sidebar-expand"]').trigger('pointerenter')
    await vi.advanceTimersByTimeAsync(180)

    expect(wrapper.get('#app-sidebar').attributes('inert')).toBeUndefined()
    expect(visible.value).toBe(false)
    expect(wrapper.get('[data-test="sidebar-expand"]').attributes('aria-expanded')).toBe('true')
  })
})

function sidebarDom(): { outside: HTMLElement; toggle: HTMLElement; panel: HTMLElement } {
  document.body.innerHTML =
    '<button id="outside">Outside</button><button id="sidebar-toggle-button">Toggle</button>' +
    '<div id="app-sidebar"><button>First</button><a href="/">Link</a></div>'

  return {
    outside: document.getElementById('outside') as HTMLElement,
    toggle: document.getElementById('sidebar-toggle-button') as HTMLElement,
    panel: document.getElementById('app-sidebar') as HTMLElement
  }
}

function pointerAt(
  type: string,
  init: PointerEventInit & { pointerId?: number }
): PointerEvent {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...init })

  if (init.pointerId !== undefined) {
    Object.defineProperty(event, 'pointerId', { value: init.pointerId })
  }

  return event as PointerEvent
}

describe('useSidebar peek paths (#675)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('toggles with motion only when asked, clearing the flag after 200ms', () => {
    const sidebar = useSidebar()

    sidebar.toggleSidebar(true)
    expect(sidebar.visible.value).toBe(false)
    expect(sidebar.motion.value).toBe(true)

    vi.advanceTimersByTime(200)
    expect(sidebar.motion.value).toBe(false)

    sidebar.toggleSidebar()
    expect(sidebar.visible.value).toBe(true)
    expect(sidebar.motion.value).toBe(false)
  })

  it('moves focus to the toggle when hiding focus that sat in the panel', () => {
    const { panel, toggle } = sidebarDom()
    const first = panel.querySelector('button') as HTMLElement
    const sidebar = useSidebar()

    first.focus()
    sidebar.toggleSidebar()

    expect(sidebar.visible.value).toBe(false)
    expect(document.activeElement).toBe(toggle)
  })

  it('toggling clears any open peek', () => {
    sidebarDom()
    const sidebar = useSidebar()

    sidebar.toggleSidebar()
    sidebar.revealPeek('button')
    expect(sidebar.peekMode.value).toBe('button')

    sidebar.toggleSidebar(true)
    expect(sidebar.peekMode.value).toBeNull()
    expect(sidebar.visible.value).toBe(true)
    expect(sidebar.motion.value).toBe(true)
  })

  it('records fullscreen and reports state once per change, swallowing failures', async () => {
    const sidebar = useSidebar()

    sidebar.setFullscreen(true)
    expect(sidebar.fullscreen.value).toBe(true)

    await sidebar.reportSidebarState(true)
    await sidebar.reportSidebarState(true)
    expect(sidebarReports).toHaveBeenCalledTimes(1)

    await sidebar.reportSidebarState(null)
    expect(sidebarReports).toHaveBeenLastCalledWith({ open: null })
  })

  it('restores the pre-peek focus on dismiss and clears after the closing motion', () => {
    const { outside, panel, toggle } = sidebarDom()
    const sidebar = useSidebar()

    sidebar.toggleSidebar()
    outside.focus()
    sidebar.revealPeek('button')

    const first = panel.querySelector('button') as HTMLElement
    first.focus()
    sidebar.dismissPeek(true)

    expect(document.activeElement).toBe(outside)
    expect(sidebar.peekClosing.value).toBe(true)

    vi.advanceTimersByTime(200)
    expect(sidebar.peekMode.value).toBeNull()
    expect(toggle).toBeDefined()
  })

  it('dismisses without the closing wait under reduced motion', () => {
    sidebarDom()
    const sidebar = useSidebar()

    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query.includes('reduce'),
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
          addListener: () => {},
          removeListener: () => {},
          dispatchEvent: () => false,
          onchange: null
        }) as MediaQueryList
    )

    sidebar.toggleSidebar()
    sidebar.revealPeek('button')
    sidebar.dismissPeek()

    expect(sidebar.peekMode.value).toBeNull()
    expect(sidebar.peekClosing.value).toBe(false)
  })

  it('keyboard peek focuses the first panel item and dismisses instantly', async () => {
    const { panel } = sidebarDom()
    const sidebar = useSidebar()

    sidebar.toggleSidebar()
    sidebar.keyboardPeek()
    await Promise.resolve()

    expect(sidebar.peekMode.value).toBe('keyboard')
    expect(panel.contains(document.activeElement)).toBe(true)

    sidebar.dismissPeek()
    expect(sidebar.peekMode.value).toBeNull()
  })

  it('suppresses a scheduled peek while a popup is open or the sidebar is docked', () => {
    const { panel } = sidebarDom()
    const sidebar = useSidebar()

    sidebar.schedulePeek(100, 'edge')
    vi.advanceTimersByTime(100)
    expect(sidebar.peekMode.value).toBeNull()

    sidebar.toggleSidebar()
    panel.insertAdjacentHTML('beforeend', '<div aria-modal="true"></div>')
    sidebar.schedulePeek(100, 'button')
    vi.advanceTimersByTime(100)
    expect(sidebar.peekMode.value).toBeNull()
    panel.querySelector('[aria-modal="true"]')?.remove()

    sidebar.schedulePeek(100, 'button')
    sidebar.schedulePeek(500, 'edge')
    vi.advanceTimersByTime(100)
    expect(sidebar.peekMode.value).toBe('button')
  })

  it('closes an open peek instead of leaving it stuck when a popup appears', () => {
    const { panel } = sidebarDom()
    const sidebar = useSidebar()

    sidebar.toggleSidebar()
    sidebar.revealPeek('button')
    panel.insertAdjacentHTML('beforeend', '<div aria-modal="true"></div>')
    sidebar.closePeekAfter(80)
    vi.advanceTimersByTime(80)

    expect(sidebar.peekMode.value).toBeNull()
  })

  it('leavePeek keeps a button peek, closes an edge peek, and spares a keyboard peek', () => {
    sidebarDom()
    const sidebar = useSidebar()

    sidebar.toggleSidebar()
    sidebar.revealPeek('button')
    sidebar.leavePeek()
    vi.advanceTimersByTime(500)
    expect(sidebar.peekMode.value).toBe('button')

    sidebar.clearPeek()
    sidebar.revealPeek('edge')
    sidebar.leavePeek()
    vi.advanceTimersByTime(80)
    expect(sidebar.peekClosing.value).toBe(true)
    vi.advanceTimersByTime(200)
    expect(sidebar.peekMode.value).toBeNull()

    sidebar.revealPeek('keyboard')
    sidebar.leavePeek()
    vi.advanceTimersByTime(500)
    expect(sidebar.peekMode.value).toBe('keyboard')
  })

  it('trackEdge opens from the 16px edge and cancels over interactive content or a press', () => {
    const { panel } = sidebarDom()
    const sidebar = useSidebar()

    sidebar.toggleSidebar()
    panel.addEventListener('pointermove', (event) => {
      sidebar.trackEdge(event as PointerEvent)
    })

    panel.dispatchEvent(pointerAt('pointermove', { clientX: 10, clientY: 100 }))
    vi.advanceTimersByTime(100)
    expect(sidebar.peekMode.value).toBe('edge')
    sidebar.clearPeek()

    panel.dispatchEvent(pointerAt('pointermove', { clientX: 10, clientY: 30 }))
    vi.advanceTimersByTime(200)
    expect(sidebar.peekMode.value).toBeNull()

    panel.dispatchEvent(pointerAt('pointermove', { clientX: 10, clientY: 100, buttons: 1 }))
    vi.advanceTimersByTime(200)
    expect(sidebar.peekMode.value).toBeNull()

    const first = panel.querySelector('button') as HTMLElement
    first.dispatchEvent(pointerAt('pointermove', { clientX: 10, clientY: 100 }))
    vi.advanceTimersByTime(200)
    expect(sidebar.peekMode.value).toBeNull()
  })

  it('trackButtonPath keeps the peek inside the joined path and closes outside it', () => {
    const { toggle } = sidebarDom()
    const sidebar = useSidebar()

    sidebar.toggleSidebar()
    sidebar.revealPeek('button')
    toggle.getBoundingClientRect = () =>
      ({ left: 0, right: 300, top: 0, bottom: 44, width: 300, height: 44, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect

    sidebar.trackButtonPath(pointerAt('pointermove', { clientX: 40, clientY: 10 }))
    vi.advanceTimersByTime(1000)
    expect(sidebar.peekMode.value).toBe('button')

    sidebar.trackButtonPath(pointerAt('pointermove', { clientX: 400, clientY: 100 }))
    vi.advanceTimersByTime(80)
    expect(sidebar.peekClosing.value).toBe(true)
    vi.advanceTimersByTime(200)
    expect(sidebar.peekMode.value).toBeNull()

    sidebar.revealPeek('button')
    sidebar.trackButtonPath(pointerAt('pointermove', { clientX: 400, clientY: 10 }))
    vi.advanceTimersByTime(80)
    expect(sidebar.peekMode.value).toBe('button')
    vi.advanceTimersByTime(280)
    expect(sidebar.peekClosing.value).toBe(true)
  })

  it('trackButtonPath tolerates a missing panel', () => {
    const sidebar = useSidebar()

    expect(() =>
      sidebar.trackButtonPath(pointerAt('pointermove', { clientX: 1, clientY: 1 }))
    ).not.toThrow()
  })

  it('cancelPendingReveal only cancels while no peek is open', () => {
    sidebarDom()
    const sidebar = useSidebar()

    sidebar.toggleSidebar()
    sidebar.schedulePeek(100, 'edge')
    sidebar.cancelPendingReveal()
    vi.advanceTimersByTime(200)
    expect(sidebar.peekMode.value).toBeNull()

    sidebar.revealPeek('edge')
    sidebar.cancelPendingReveal()
    expect(sidebar.peekMode.value).toBe('edge')
  })
})

describe('sidebar width persistence and the separator (#675)', () => {
  it('reads a clamped stored width and falls back to the initial on junk or failure', () => {
    window.localStorage.setItem('duty-tracker.sidebarWidth', '999')
    useSidebar().reset()
    expect(useSidebar().preferredWidth.value).toBe(320)

    window.localStorage.setItem('duty-tracker.sidebarWidth', 'junk')
    useSidebar().reset()
    expect(useSidebar().preferredWidth.value).toBe(220)

    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('unavailable')
    })
    useSidebar().reset()
    expect(useSidebar().preferredWidth.value).toBe(220)
    vi.restoreAllMocks()
  })

  it('commits a clamped width and survives a failing store', () => {
    const sidebar = useSidebar()

    sidebar.commitWidth(999)
    expect(sidebar.preferredWidth.value).toBe(320)
    expect(window.localStorage.getItem('duty-tracker.sidebarWidth')).toBe('320')

    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('unavailable')
    })
    expect(() => sidebar.commitWidth(240)).not.toThrow()
    expect(sidebar.preferredWidth.value).toBe(240)
    vi.restoreAllMocks()
  })

  it('steps the width from the separator keyboard handler', () => {
    const sidebar = useSidebar()
    sidebar.reset()

    const key = (init: KeyboardEventInit) => new KeyboardEvent('keydown', init)

    sidebar.onSeparatorKeyDown(key({ key: 'ArrowRight' }))
    expect(sidebar.preferredWidth.value).toBe(236)

    sidebar.onSeparatorKeyDown(key({ key: 'End' }))
    expect(sidebar.preferredWidth.value).toBe(320)

    sidebar.onSeparatorKeyDown(key({ key: 'x' }))
    expect(sidebar.preferredWidth.value).toBe(320)

    sidebar.onSeparatorKeyDown(key({ key: 'ArrowLeft', ctrlKey: true }))
    expect(sidebar.preferredWidth.value).toBe(320)
  })

  it('drags the width from the separator edge and persists on release', () => {
    const sidebar = useSidebar()
    sidebar.reset()

    const edge = document.createElement('div')
    const capture = vi.fn()
    const release = vi.fn()
    edge.setPointerCapture = capture
    edge.releasePointerCapture = release
    edge.hasPointerCapture = () => true
    document.body.appendChild(edge)
    edge.addEventListener('pointerdown', (event) => {
      sidebar.onSeparatorPointerDown(event as PointerEvent)
    })

    const down = pointerAt('pointerdown', { clientX: 220, button: 0, pointerId: 7 })
    Object.defineProperty(down, 'isPrimary', { value: true })
    edge.dispatchEvent(down)
    expect(sidebar.resizing.value).toBe(true)

    const move = pointerAt('pointermove', { clientX: 260, pointerId: 7 })
    edge.dispatchEvent(move)
    expect(sidebar.preferredWidth.value).toBe(260)

    const other = pointerAt('pointermove', { clientX: 300, pointerId: 9 })
    edge.dispatchEvent(other)
    expect(sidebar.preferredWidth.value).toBe(260)

    edge.dispatchEvent(pointerAt('pointerup', { pointerId: 7 }))
    expect(sidebar.resizing.value).toBe(false)
    expect(window.localStorage.getItem('duty-tracker.sidebarWidth')).toBe('260')
  })

  it('ignores a separator drag that is not a primary press', () => {
    const sidebar = useSidebar()
    sidebar.reset()

    const edge = document.createElement('div')
    edge.setPointerCapture = vi.fn()
    edge.hasPointerCapture = () => false
    document.body.appendChild(edge)
    edge.addEventListener('pointerdown', (event) => {
      sidebar.onSeparatorPointerDown(event as PointerEvent)
    })

    const down = pointerAt('pointerdown', { clientX: 220, button: 0, pointerId: 3 })
    Object.defineProperty(down, 'isPrimary', { value: false })
    edge.dispatchEvent(down)

    expect(sidebar.resizing.value).toBe(false)
  })
})

describe('shell peek gestures (#675)', () => {
  it('opens a keyboard peek from ArrowDown on the toggle and closes it on Escape', async () => {
    const { wrapper } = await mountApp()
    const sidebar = useSidebar()

    await wrapper.get('[data-test="sidebar-collapse"]').trigger('click')
    await wrapper.get('[data-test="sidebar-expand"]').trigger('keydown', { key: 'ArrowDown' })
    await flushPromises()

    expect(sidebar.peekMode.value).toBe('keyboard')
    expect(wrapper.get('#app-sidebar').element.contains(document.activeElement)).toBe(true)

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()

    expect(sidebar.peekMode.value).toBeNull()
  })

  it('closes a peek on an outside pointerdown and on focus leaving the panel', async () => {
    const { wrapper } = await mountApp()
    const sidebar = useSidebar()

    await wrapper.get('[data-test="sidebar-collapse"]').trigger('click')
    sidebar.keyboardPeek()
    await flushPromises()
    expect(sidebar.peekMode.value).toBe('keyboard')

    const outside = document.createElement('button')
    outside.textContent = 'Elsewhere'
    document.body.appendChild(outside)
    outside.focus()
    await flushPromises()
    expect(sidebar.peekMode.value).toBeNull()

    sidebar.keyboardPeek()
    await flushPromises()
    expect(sidebar.peekMode.value).toBe('keyboard')

    wrapper.get('.app-shell__workspace').element.dispatchEvent(
      new MouseEvent('pointerdown', { bubbles: true })
    )
    await flushPromises()
    expect(sidebar.peekMode.value).toBeNull()
  })

  it('steps the width from the rendered separator', async () => {
    const { wrapper } = await mountApp()
    const sidebar = useSidebar()
    const before = sidebar.preferredWidth.value
    const separator = wrapper.get('.app-sidebar-resize')

    // S6843/S6845: a button cannot carry role="separator" (non-interactive role on an interactive
    // element) and aria-value* is invalid there. A focusable slider is the interactive role that
    // legitimately supports aria-valuenow/min/max + orientation, so the width stays announced.
    expect(separator.element.tagName).toBe('DIV')
    expect(separator.attributes('tabindex')).toBe('0')
    expect(separator.attributes('role')).toBe('slider')
    expect(separator.attributes('aria-orientation')).toBe('vertical')
    expect(separator.attributes('aria-label')).toBe('Resize sidebar')
    expect(separator.attributes('aria-controls')).toBe('app-sidebar')
    expect(separator.attributes('aria-valuemin')).toBe('180')
    expect(separator.attributes('aria-valuemax')).toBe('320')
    expect(separator.attributes('aria-valuenow')).toBe(String(before))
    ;(separator.element as HTMLElement).focus()
    expect(document.activeElement).toBe(separator.element)

    await separator.trigger('keydown', { key: 'ArrowRight' })

    expect(sidebar.preferredWidth.value).toBe(before + 16)

    await separator.trigger('keydown', { key: 'ArrowUp' })

    expect(sidebar.preferredWidth.value).toBe(before + 32)
  })
})
