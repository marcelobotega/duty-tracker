import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import App from '~/App.vue'
import { useQuickOpen } from '~/composables/useQuickOpen'
import { appRoutes } from '~/router'
import { appPlugins } from './support/app'
import { HISTORY_PAGE, NOW, PERIOD } from './support/data'
import { SET_UP, installMockBridge, success } from './support/mock-bridge'

/**
 * Quick Open (#614): the `⌘K` command's palette, over the five Settings panes and the periods. It is
 * a command, not a destination, so this suite opens it through the composable the command calls, the
 * way the shell mount does.
 */
async function mountApp() {
  const router = createRouter({ history: createMemoryHistory(), routes: appRoutes })

  await router.push('/')
  await router.isReady()

  const wrapper = mount(App, {
    global: { plugins: appPlugins([router]) },
    attachTo: document.body
  })

  await flushPromises()

  return { wrapper, router }
}

async function openPalette() {
  const host = await mountApp()

  useQuickOpen().openPalette()
  await flushPromises()

  return host
}

function items(): HTMLElement[] {
  return [...document.body.querySelectorAll<HTMLElement>('.app-quick-open__item')]
}

function item(text: string): HTMLElement | undefined {
  return items().find((candidate) => candidate.textContent?.trim() === text)
}

beforeEach(() => {
  installMockBridge({
    'setup:status': () => SET_UP,
    'clock:now': () => success(NOW),
    'onCallPeriods:list': () => success(HISTORY_PAGE),
    'incidents:list': () =>
      success({ content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 })
  })
})

afterEach(() => {
  useQuickOpen().close()
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

enableAutoUnmount(afterEach)

describe('Quick Open', () => {
  it('lists the five Settings panes and the periods', async () => {
    await openPalette()

    expect(item('Settings: Profile')).toBeDefined()
    expect(item('Settings: Allowance')).toBeDefined()
    expect(item('Settings: Calendar feed')).toBeDefined()
    expect(item('Settings: Data')).toBeDefined()
    expect(item('Settings: Updates')).toBeDefined()
    expect(item('5 Jan 2026 14:00 – 12 Jan 2026 14:00')).toBeDefined()
  })

  it('keeps its Settings listed while the first period page is pending', async () => {
    let release: (() => void) | undefined

    installMockBridge({
      'setup:status': () => SET_UP,
      'clock:now': () => success(NOW),
      'onCallPeriods:list': () =>
        new Promise((resolve) => {
          release = () => resolve(success(HISTORY_PAGE))
        }),
      'incidents:list': () =>
        success({ content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 })
    })

    const { wrapper, router } = await openPalette()

    expect(document.body.textContent).toContain('Loading…')
    expect(item('Settings: Data')).toBeDefined()

    // Enter opens the first thing on screen, not a period the palette has not read yet.
    await wrapper.find('[data-test="quick-open-search"]').trigger('keydown', { key: 'Enter' })
    await flushPromises()

    expect(router.currentRoute.value.name).toBe('settings-profile')

    release?.()
    await flushPromises()
  })

  it('does not say nothing matches while pages are still unread', async () => {
    let calls = 0

    installMockBridge({
      'setup:status': () => SET_UP,
      'clock:now': () => success(NOW),
      // The first page is full of future periods; the page that may hold the match stays unread.
      'onCallPeriods:list': () => {
        calls++

        return calls === 1
          ? success({ ...HISTORY_PAGE, content: [(HISTORY_PAGE.content ?? [])[0]!], totalPages: 2 })
          : new Promise(() => {})
      },
      'incidents:list': () =>
        success({ content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 })
    })

    const { wrapper } = await openPalette()

    await wrapper.find('[data-test="quick-open-search"]').setValue('nothing like this')

    expect(document.body.textContent).not.toContain('Nothing matches')
    // The sentinel stays mounted so the observer can ask for the page that may hold the match.
    expect(document.body.querySelector('.app-quick-open__sentinel')).not.toBeNull()
  })

  it('says nothing matches only once the search is complete', async () => {
    const { wrapper } = await openPalette()

    await wrapper.find('[data-test="quick-open-search"]').setValue('nothing like this')

    expect(document.body.textContent).toContain('Nothing matches “nothing like this”.')
  })

  it('filters both groups by what the reader types', async () => {
    const { wrapper } = await openPalette()

    await wrapper.find('[data-test="quick-open-search"]').setValue('calendar')

    expect(items()).toHaveLength(1)
    expect(item('Settings: Calendar feed')).toBeDefined()
  })

  it('opens a Settings pane and closes the palette', async () => {
    const { router } = await openPalette()

    item('Settings: Data')?.click()
    await flushPromises()

    expect(router.currentRoute.value.name).toBe('settings-data')
    expect(document.body.querySelector('.app-quick-open__groups')).toBeNull()
  })

  it('opens a period and closes the palette', async () => {
    const { router } = await openPalette()

    item('5 Jan 2026 14:00 – 12 Jan 2026 14:00')?.click()
    await flushPromises()

    expect(router.currentRoute.value.name).toBe('period')
    expect(router.currentRoute.value.params.id).toBe(String(PERIOD.id))
    expect(document.body.querySelector('.app-quick-open__groups')).toBeNull()
  })

  it('opens the first match when the reader presses Enter', async () => {
    const { wrapper, router } = await openPalette()

    const search = wrapper.find('[data-test="quick-open-search"]')

    await search.setValue('allowance')
    await search.trigger('keydown', { key: 'Enter' })
    await flushPromises()

    expect(router.currentRoute.value.name).toBe('settings-allowance')
  })
})
