import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import App from '~/App.vue'
import { appRoutes } from '~/router'
import { appPlugins } from './support/app'
import { HISTORY_PAGE, NOW, PROFILE, RATE_PAGE } from './support/data'
import { emitAppCommand } from './support/bridge'
import { SET_UP, installMockBridge, success } from './support/mock-bridge'

/**
 * Settings (#676): four panes and one navigation surface. While a pane is open the shell's sidebar
 * holds the Settings navigation instead of the source list, so the workspace is a document with a
 * single `h1` naming the pane rather than a screen with a tab strip under its title.
 */
const PANES = [
  { label: 'Profile', route: 'settings-profile', path: '/settings/profile', text: 'Appearance' },
  { label: 'Allowance', route: 'settings-allowance', path: '/settings/allowance', text: 'Time slot' },
  {
    label: 'Calendar feed',
    route: 'settings-feed',
    path: '/settings/feed',
    text: 'Incident.io calendar feed URL'
  },
  { label: 'Data', route: 'settings-data', path: '/settings/data', text: 'Start over' }
] as const

async function mountAt(path = '/settings/profile') {
  installMockBridge({
    'setup:status': () => SET_UP,
    'profile:get': () => success(PROFILE),
    'theme:get': () => success({ preference: 'system' }),
    'compensationRates:list': () => success(RATE_PAGE),
    'update:status': () =>
      success({ version: '1.3.0', staged: null, dismissed: false, enabled: true }),
    'clock:now': () => success(NOW),
    'onCallPeriods:list': () => success(HISTORY_PAGE)
  })

  const router = createRouter({ history: createMemoryHistory(), routes: appRoutes })

  await router.push(path)
  await router.isReady()

  const wrapper = mount(App, {
    global: { plugins: appPlugins([router]) },
    attachTo: document.body
  })

  await flushPromises()

  return { wrapper, router }
}

type Wrapper = Awaited<ReturnType<typeof mountAt>>['wrapper']

/** The one navigation the sidebar draws while a Settings pane is open. */
function settingsNav(wrapper: Wrapper) {
  return wrapper.get('#app-sidebar nav[aria-label="Settings"]')
}

function paneRows(wrapper: Wrapper) {
  return settingsNav(wrapper).findAll('a')
}

function rowFor(wrapper: Wrapper, label: string) {
  const row = paneRows(wrapper).find((candidate) => candidate.text() === label)

  expect(row).toBeDefined()

  return row as NonNullable<typeof row>
}

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('the Settings sidebar', () => {
  it('replaces the lockup and the source list with Back, the heading and the four panes', async () => {
    const { wrapper } = await mountAt()
    const nav = settingsNav(wrapper)

    expect(wrapper.find('.app-shell__lockup').exists()).toBe(false)
    expect(wrapper.find('.app-source-list').exists()).toBe(false)
    expect(nav.text()).toContain('Settings')
    expect(nav.get('button').text()).toBe('Back to app')
    expect(paneRows(wrapper).map((row) => row.text())).toEqual(PANES.map((pane) => pane.label))
    expect(
      paneRows(wrapper).map((row, index) => row.attributes('href')?.endsWith(PANES[index].path))
    ).toEqual(PANES.map(() => true))
  })

  it('is the sidebar’s only navigation', async () => {
    const { wrapper } = await mountAt()

    expect(wrapper.findAll('.app-shell__sidebar nav')).toHaveLength(1)
    expect(wrapper.find('nav[aria-label="Destinations"]').exists()).toBe(false)
    // One `h1` per screen, and it names the pane rather than the destination.
    expect(wrapper.findAll('h1').map((heading) => heading.text())).toEqual(['Profile'])
  })

  it('keeps the update notice out of the sidebar, floated at the top right', async () => {
    const { wrapper } = await mountAt()

    emitAppCommand({ type: 'update-ready', version: '1.3.0' })
    await flushPromises()

    const notice = wrapper.get('[data-test="update-notice"]')

    expect(notice.element.closest('#app-sidebar')).toBeNull()
    expect(notice.element.closest('.app-shell')).not.toBeNull()
  })

  it.each(PANES)('marks the $label row and titles the workspace with it', async ({ label, path, text }) => {
    const { wrapper, router } = await mountAt(path)

    expect(router.currentRoute.value.path).toBe(path)
    expect(wrapper.text()).toContain(text)
    expect(paneRows(wrapper).map((row) => row.attributes('aria-current'))).toEqual(
      PANES.map((pane) => (pane.label === label ? 'page' : undefined))
    )
    expect(wrapper.findAll('h1').map((heading) => heading.text())).toEqual([label])
  })

  it('moves to the pane a row names, and leaves focus on that row', async () => {
    const { wrapper, router } = await mountAt()
    const allowance = rowFor(wrapper, 'Allowance')

    allowance.element.focus()
    await allowance.trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.name).toBe('settings-allowance')
    expect(document.activeElement).toBe(allowance.element)
    expect(rowFor(wrapper, 'Allowance').attributes('aria-current')).toBe('page')
  })

  it('carries no segmented control in the workspace', async () => {
    const { wrapper } = await mountAt()

    // The pane's own `Appearance` radio group is a preference; the destination's navigation is not a
    // control in the document at all.
    expect(wrapper.find('[data-test="settings-panes"]').exists()).toBe(false)
    expect(wrapper.find('.app-settings__nav').exists()).toBe(false)
    expect(wrapper.findAll('.app-page__header > .app-segments')).toHaveLength(0)
  })

  it('returns to the destination the window came from', async () => {
    const { wrapper, router } = await mountAt('/periods')
    const settingsRow = wrapper.get('.app-source-list a[href="/settings"]')

    await settingsRow.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('settings-profile')

    await settingsNav(wrapper).get('button').trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.path).toBe('/periods')
    expect(wrapper.find('.app-shell__lockup').exists()).toBe(true)
    expect(wrapper.find('nav[aria-label="Settings"]').exists()).toBe(false)
    expect(wrapper.get('.app-source-list a[href="/periods"]').attributes('aria-current')).toBe('page')
  })

  it('walks back when the destination is the entry behind the window', async () => {
    const { wrapper, router } = await mountAt('/periods')

    await wrapper.get('.app-source-list a[href="/settings"]').trigger('click')
    await flushPromises()

    // A hash history keeps the entry behind the window in `state.back`, so Back is a real history
    // back rather than a second visit. The memory history this suite mounts with keeps no state of
    // its own, so the suite states what the window would have.
    router.options.history.state.back = '/periods'

    const back = vi.spyOn(router, 'back').mockImplementation(() => {})
    await settingsNav(wrapper).get('button').trigger('click')
    await flushPromises()

    expect(back).toHaveBeenCalledOnce()
  })

  it('returns to Current when the pane was the window’s first address', async () => {
    const { wrapper, router } = await mountAt('/settings/data')

    await settingsNav(wrapper).get('button').trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.path).toBe('/')
  })

  it('leaves the source list alone outside Settings', async () => {
    const { wrapper } = await mountAt('/periods')

    expect(wrapper.findAll('.app-shell__sidebar nav')).toHaveLength(1)
    expect(wrapper.get('.app-shell__lockup').text()).toContain('Duty Tracker')
    expect(wrapper.find('nav[aria-label="Settings"]').exists()).toBe(false)
  })
})
