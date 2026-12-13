import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import App from '~/App.vue'
import { usePeriodSheet } from '~/composables/usePeriodSheet'
import { appRoutes, createAppRouter, routes } from '~/router'
import { appPlugins } from './support/app'
import { HISTORY_PAGE, NOW, PERIOD, PROFILE, RATE_PAGE } from './support/data'
import { SET_UP, installMockBridge, success } from './support/mock-bridge'

/**
 * The contract's route map, row by row (`docs/design/screens.md` § The route map): the path the
 * window navigates to, the name the router and the tray's commands use, and the heading the screen
 * renders. The heading changes as #610-#612 fill the screens in; the route does not.
 */
const ROUTE_MAP: readonly { path: string, name: string, heading: string, text?: string }[] = [
  // `Current` is the active-or-next period's workspace, so its heading is that period's range.
  { path: '/', name: 'current', heading: '5 Jan 2026 – 12 Jan 2026' },
  { path: '/periods', name: 'periods', heading: 'Periods' },
  // `/settings` is the index redirect; the four panes are the reachable screens.
  // Each pane names itself: the sidebar says Settings, so the workspace's `h1` is the pane (#676).
  { path: '/settings/profile', name: 'settings-profile', heading: 'Profile', text: 'Working days' },
  { path: '/settings/allowance', name: 'settings-allowance', heading: 'Allowance', text: 'Time slot' },
  { path: '/settings/feed', name: 'settings-feed', heading: 'Calendar feed', text: 'Incident.io calendar feed URL' },
  { path: '/settings/data', name: 'settings-data', heading: 'Data', text: 'Start over' },
  // One workspace, one header: every segment renders the period's range as its title.
  { path: '/oncall/1', name: 'period', heading: '5 Jan 2026 – 12 Jan 2026' },
  { path: '/oncall/1/earnings', name: 'period-earnings', heading: '5 Jan 2026 – 12 Jan 2026' },
  { path: '/oncall/1/report', name: 'period-report', heading: '5 Jan 2026 – 12 Jan 2026' },
  { path: '/does-not-exist', name: 'not-found', heading: 'There is no page at that address' }
]

/** The routes the map deletes: gone, not aliased, not redirected. */
const DELETED = ['/oncall/new', '/oncall/1/edit', '/calendar-feed', '/past']

enableAutoUnmount(afterEach)

async function mountAt(path: string) {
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

/** The sheet's own element: the part renders it as a popover in the top layer. */
function sheet() {
  return document.querySelector<HTMLElement>('[data-slot="dialog-content"]')
}

beforeEach(() => {
  installMockBridge({
    'setup:status': () => SET_UP,
    'clock:now': () => success(NOW),
    'onCallPeriods:list': () => success(HISTORY_PAGE),
    'onCallPeriods:get': () => success(PERIOD),
    'incidents:list': () => success({ content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 }),
    'profile:get': () => success(PROFILE),
    'compensationRates:list': () => success(RATE_PAGE),
    'theme:get': () => success({ preference: 'system' }),
    'update:status': () =>
      success({ version: '1.3.0', staged: null, dismissed: false, enabled: true })
  })
})

afterEach(() => {
  // The sheet's state belongs to the window, so a suite that leaves it open leaves it open for the
  // next mount; closing is the reset.
  usePeriodSheet().close()
  vi.unstubAllGlobals()
})

describe('the route map', () => {
  it('builds the same routes for the window and the tests', () => {
    const router = createAppRouter()

    expect(router.options.routes).toEqual(routes)
  })

  it.each(ROUTE_MAP)('names $path $name', async ({ path, name }) => {
    const router = createRouter({ history: createMemoryHistory(), routes: appRoutes })

    await router.push(path)

    expect(router.currentRoute.value.name).toBe(name)
  })

  it('keeps the settings name on /settings, which redirects to its first pane', () => {
    const router = createRouter({ history: createMemoryHistory(), routes: appRoutes })

    expect(router.resolve('/settings').name).toBe('settings')
  })

  it('redirects /settings to the profile pane, whose row the sidebar marks', async () => {
    const { wrapper, router } = await mountAt('/settings')

    expect(router.currentRoute.value.path).toBe('/settings/profile')
    expect(wrapper.get('nav[aria-label="Settings"] a[aria-current="page"]').text()).toBe('Profile')
  })

  it.each(ROUTE_MAP)('renders $path at its heading', async ({ path, heading, text }) => {
    const { wrapper } = await mountAt(path)

    // Every screen has one `h1`; on Settings it names the pane the address opened.
    expect(wrapper.findAll('h1').map((title) => title.text())).toEqual([heading])

    if (text !== undefined) {
      expect(wrapper.text()).toContain(text)
    }
  })

  it.each(DELETED)('deletes %s rather than aliasing it', async (path) => {
    const { router, wrapper } = await mountAt(path)

    expect(router.currentRoute.value.name).toBe('not-found')
    // Still inside the shell: the source list survives a dead address.
    expect(wrapper.find('.app-source-list').exists()).toBe(true)
  })

  it('has no route to the first-run wizard, so nothing can link to it', async () => {
    const names = routes.flatMap((route) => [
      String(route.name),
      ...(route.children ?? []).map((child) => String(child.name))
    ])

    // The gate is the only way into the wizard (#504, #612): it decides before a route renders.
    expect(names.filter((name) => /setup|wizard|first-run/i.test(name))).toEqual([])
    expect(
      routes.filter((route) => /setup|wizard|first-run/i.test(route.path))
    ).toEqual([])

    const { router } = await mountAt('/wizard')

    expect(router.currentRoute.value.name).toBe('not-found')
  })

  it('falls to not-found for a non-numeric period id', async () => {
    const { router } = await mountAt('/oncall/not-a-number')

    expect(router.currentRoute.value.name).toBe('not-found')
  })

  it('lands on the segment a reload asks for', async () => {
    // A reload is the router building from the address alone, so the deep link is mounted fresh.
    const { router } = await mountAt(`/oncall/${PERIOD.id}/earnings`)

    expect(router.currentRoute.value.name).toBe('period-earnings')
    expect(router.currentRoute.value.params.id).toBe(String(PERIOD.id))
  })
})

describe('the two sheets', () => {
  it('opens the period sheet from ?edit and clears the flag', async () => {
    const { router } = await mountAt(`/oncall/${PERIOD.id}?edit`)

    expect(sheet()?.querySelector('.app-dialog__title')?.textContent).toBe('Edit on-call period')

    // The holiday names are input values, so they are read off the inputs.
    const values = [...(sheet()?.querySelectorAll('input') ?? [])].map(
      (input) => (input as HTMLInputElement).value
    )

    expect(values).toContain('Epiphany')
    expect(router.currentRoute.value.query.edit).toBeUndefined()
  })

  it('opens the incident sheet from ?incident=new and clears the flag', async () => {
    const { router } = await mountAt(`/oncall/${PERIOD.id}?incident=new`)

    expect(sheet()?.querySelector('.app-dialog__title')?.textContent).toBe('Log incident')
    expect(sheet()?.querySelector('[data-test="incident-name"]')).not.toBeNull()
    expect(router.currentRoute.value.query.incident).toBeUndefined()
  })

  it('opens the create sheet from the current screen, with no period behind it', async () => {
    installMockBridge({
      'setup:status': () => SET_UP,
      'clock:now': () => success(NOW),
      'onCallPeriods:list': () =>
        success({ content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 })
    })

    const { wrapper } = await mountAt('/')

    const create = wrapper.findAll('button').find((button) => button.text() === 'New period')

    expect(create).toBeDefined()
    await create?.trigger('click')
    await flushPromises()

    expect(sheet()?.querySelector('.app-dialog__title')?.textContent).toBe('New on-call period')
    // The create has no period to delete and no stored range to show.
    expect(sheet()?.querySelector('[data-test="period-delete"]')).toBeNull()
    expect(sheet()?.textContent).toContain('No holidays for this period.')
    // Two range fields carry a date and a time; the empty holiday list adds one day field and one
    // name field, and no row of its own.
    expect(sheet()?.querySelectorAll('[data-slot="date-picker-input"]')).toHaveLength(3)
    expect(sheet()?.querySelectorAll('[data-slot="time-input"]')).toHaveLength(2)
    expect(sheet()?.querySelector('input[placeholder="e.g. Company day off"]')).not.toBeNull()
  })
})
