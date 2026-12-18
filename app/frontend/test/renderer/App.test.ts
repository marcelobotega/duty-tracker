import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import App from '~/App.vue'
import { appRoutes } from '~/router'
import { appPlugins } from './support/app'
import { HISTORY_PAGE, NOW, PROFILE, RATE_PAGE } from './support/data'
import { SET_UP, installMockBridge, success } from './support/mock-bridge'

async function mountApp(path = '/') {
  const router = createRouter({ history: createMemoryHistory(), routes: appRoutes })

  await router.push(path)
  await router.isReady()

  const wrapper = mount(App, { global: { plugins: appPlugins([router]) } })

  await flushPromises()

  return { wrapper, router }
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
  vi.unstubAllGlobals()
})

/**
 * The shell (#608): the window's frame, not a screen. The header, its theme button and its settings
 * button are gone — the source list is the only navigation — and the three things the contract fixes
 * are the three destinations, the empty title-bar band and the floating update notice.
 */
describe('the shell', () => {
  it('offers exactly the three stateless destinations', async () => {
    const { wrapper } = await mountApp()
    const rows = wrapper.findAll('.app-source-list a')

    expect(rows.map((row) => row.text())).toEqual(['Current', 'Periods', 'Settings'])
    expect(rows.map((row) => row.attributes('href'))).toEqual(['/', '/periods', '/settings'])
  })

  it('marks the destination the window is on', async () => {
    const { wrapper } = await mountApp()

    expect(wrapper.get('.app-source-list a[href="/"]').attributes('aria-current')).toBe('page')
    expect(wrapper.get('.app-source-list a[href="/periods"]').attributes('aria-current')).toBeUndefined()
  })

  it('hands the sidebar to Settings while a pane is open (#676)', async () => {
    const { wrapper } = await mountApp('/settings/profile')

    // One navigation surface at a time: the destination that owns the panes is not a row beside them.
    expect(wrapper.find('.app-source-list').exists()).toBe(false)
    expect(wrapper.findAll('.app-shell__sidebar nav')).toHaveLength(1)
    expect(wrapper.find('nav[aria-label="Settings"]').exists()).toBe(true)
  })

  it('hangs no state on a row: no badge, no count', async () => {
    const { wrapper } = await mountApp()
    const rows = wrapper.findAll('.app-source-list a')

    expect(rows.every((row) => row.find('.app-badge').exists() === false)).toBe(true)
    // A row is a glyph and a name: one SVG and one label, and nothing that could carry a count.
    expect(rows.every((row) => row.findAll('svg').length === 1)).toBe(true)
    expect(rows.every((row) => row.element.children.length === 2)).toBe(true)
  })

  it('draws an empty title-bar band with no controls and no header', async () => {
    const { wrapper } = await mountApp()
    const band = wrapper.get('[data-test="titlebar-band"]')

    expect(band.text()).toBe('')
    expect(band.findAll('a, button, input, [tabindex]')).toHaveLength(0)
    expect(band.findAll('svg')).toHaveLength(0)
    // The toggle leaves the drag band and stays reachable below it (#766).
    const toggle = wrapper.get('[data-test="sidebar-collapse"]')

    expect(band.element.contains(toggle.element)).toBe(false)
    expect(toggle.attributes('aria-controls')).toBe('app-sidebar')
    expect(wrapper.find('.app-shell > header').exists()).toBe(false)
    // The header's two buttons left with it: Settings is a destination, and the theme is a Settings
    // control, not a window button.
    expect(wrapper.find('a[aria-label="Settings"]').exists()).toBe(false)
    expect(wrapper.find('button[aria-label^="Switch to "]').exists()).toBe(false)
  })

  it('keeps no update notice in the sidebar while nothing is staged', async () => {
    const { wrapper } = await mountApp()

    // The notice floats at the top right when a build is staged; the sidebar never carries it.
    expect(wrapper.find('#app-sidebar [data-test="update-notice"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="update-notice"]').exists()).toBe(false)
  })

  it('mounts the one toast region', async () => {
    const { wrapper } = await mountApp()

    expect(wrapper.find('.app-toast-region').exists()).toBe(true)
  })

  it('draws the mark as one inline SVG rather than a light and a dark asset', async () => {
    const { wrapper } = await mountApp()
    const mark = wrapper.get('.app-lockup svg')

    expect(mark.attributes('viewBox')).toBe('0 0 64 64')
    expect(mark.get('circle').attributes()).toMatchObject({ cx: '32', cy: '32', r: '16.5' })
    expect(mark.get('path').attributes('d')).toBe('M32 32 L40.2 27.3')
    expect(wrapper.find('.app-lockup img').exists()).toBe(false)
  })

  it('renders the route inside the workspace', async () => {
    const { wrapper } = await mountApp()

    // `Current` is the active period's workspace (#611), so the route's heading is its range.
    expect(wrapper.get('.app-shell__workspace h1').text()).toBe('5 Jan 2026 – 12 Jan 2026')
  })
})
