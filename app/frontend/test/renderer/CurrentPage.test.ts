import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { OnCallPeriodList } from '../../src/contract/on-call-period'
import CurrentPage from '~/pages/CurrentPage.vue'
import { appRoutes } from '~/router'
import { appPlugins } from './support/app'
import { HISTORY_PAGE, NOW, PAST_PERIOD, PERIOD, SCHEDULED_PERIOD } from './support/data'
import {
  failure,
  installMockBridge,
  success,
  type BridgeHandler
} from './support/mock-bridge'

/**
 * `Current` (#611): the workspace of the period the handover is in, or of the one that starts next,
 * or the state vocabulary's empty pane — never a summary of a period with links into a second
 * screen. The recent-past strip and the Calendar-feed button left with the route map.
 */
async function mountCurrentPage() {
  const router = createRouter({ history: createMemoryHistory(), routes: appRoutes })

  await router.push('/')
  await router.isReady()

  const wrapper = mount(CurrentPage, {
    global: { plugins: appPlugins([router]) },
    attachTo: document.body
  })

  await flushPromises()

  return { wrapper, router }
}

const NO_INCIDENTS = { content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 } as const

function answer(page: OnCallPeriodList) {
  return {
    'clock:now': () => success(NOW),
    'onCallPeriods:list': () => success(page),
    'incidents:list': () => success(NO_INCIDENTS)
  }
}

const EMPTY_PAGE: OnCallPeriodList = {
  content: [],
  page: 0,
  size: 20,
  totalElements: 0,
  totalPages: 0
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

describe('Current', () => {
  it('is the workspace of the period in progress, not a card of links to it', async () => {
    installMockBridge(answer(HISTORY_PAGE))

    const { wrapper } = await mountCurrentPage()

    expect(wrapper.get('h1').text()).toBe('5 Jan 2026 – 12 Jan 2026')
    expect(wrapper.text()).toContain('Handover 5 Jan 2026 14:00 → 12 Jan 2026 14:00')
    expect(wrapper.text()).toContain('Active')
    expect(wrapper.get('[data-test="log-incident"]').text()).toBe('Log incident')
    expect(wrapper.get('[data-test="edit-period"]').text()).toBe('Edit')
    // One workspace: the segments are the navigation, and the incidents display is the body.
    expect(wrapper.get('.app-segments').text()).toContain('Incidents')
    expect(wrapper.get('[data-test="no-incidents"]').text()).toContain(
      'No incidents logged for this period.'
    )
  })

  it('calls the next handover the current period when nothing is in progress', async () => {
    installMockBridge(answer({ ...HISTORY_PAGE, content: [SCHEDULED_PERIOD], totalElements: 1 }))

    const { wrapper } = await mountCurrentPage()

    expect(wrapper.get('h1').text()).toBe('12 Jan 2026 – 19 Jan 2026')
    expect(wrapper.text()).toContain('Scheduled')
    expect(wrapper.get('[data-test="log-incident"]').text()).toBe('Log incident')
  })

  it('offers the named empty state when there is no active or scheduled period', async () => {
    installMockBridge(answer(EMPTY_PAGE))

    const { wrapper } = await mountCurrentPage()
    const empty = wrapper.get('[data-test="no-current-period"]')

    expect(wrapper.get('h1').text()).toBe('Current')
    expect(empty.text()).toContain('No on-call period yet')
    expect(empty.text()).toContain(
      'Create one and it becomes the current period here. A period is one handover to the next: Monday 14:00 to Monday 14:00.'
    )
    expect(empty.text()).toContain('New period')
    expect(empty.text()).toContain('Browse periods')
    // A secondary button at the default height, like New period beside it.
    const browse = empty.get('a[href="/periods"]')

    expect(browse.classes()).toEqual(
      expect.arrayContaining(['app-button', 'app-button--secondary'])
    )
    expect(browse.classes()).not.toContain('app-button--compact')
    // A small glyph at the left, like New period's `+`: browsable, not a text link.
    expect(browse.find('svg').exists()).toBe(true)
    // No blank table and no segment control: there is no period to navigate.
    expect(wrapper.find('.app-segments').exists()).toBe(false)
  })

  it('leaves for the period’s own address when another segment is chosen', async () => {
    installMockBridge(answer(HISTORY_PAGE))

    const { wrapper, router } = await mountCurrentPage()
    const earnings = wrapper.findAll('[data-slot="segmented-control-item"]').find(
      (item) => item.text() === 'Earnings'
    )

    expect(earnings).toBeDefined()
    await earnings?.trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.name).toBe('period-earnings')
    expect(router.currentRoute.value.path).toBe('/oncall/1/earnings')
  })

  it('shows the envelope message and offers the read again when the list cannot be read', async () => {
    installMockBridge({
      'clock:now': () => success(NOW),
      'onCallPeriods:list': () => failure('INTERNAL', 'The periods could not be read')
    })

    const { wrapper } = await mountCurrentPage()

    expect(wrapper.text()).toContain('The periods could not be read')
    expect(wrapper.text()).toContain('Try again')
    expect(wrapper.find('[data-test="no-current-period"]').exists()).toBe(false)
  })

  it('keeps a failed page visible after earlier pages landed, and retries that page', async () => {
    let secondPageReads = 0

    installMockBridge({
      'clock:now': () => success(NOW),
      'incidents:list': () => success(NO_INCIDENTS),
      'onCallPeriods:list': (payload) => {
        const { page } = payload as { page: number }

        if (page === 0) {
          return success({
            ...HISTORY_PAGE,
            content: [SCHEDULED_PERIOD],
            totalElements: 2,
            totalPages: 2
          })
        }

        secondPageReads++

        return secondPageReads === 1
          ? failure('INTERNAL', 'The next page could not be read')
          : success({ ...HISTORY_PAGE, content: [PERIOD], page: 1, totalElements: 2, totalPages: 2 })
      }
    })

    const { wrapper } = await mountCurrentPage()

    // The page already read held only a future period, so the failure is the only answer there is;
    // it stays visible instead of letting the scheduled fallback pass for the current period.
    expect(wrapper.get('[data-test="current-error"]').text()).toContain(
      'The next page could not be read'
    )
    expect(wrapper.get('h1').text()).toBe('Current')
    expect(wrapper.find('[data-test="no-current-period"]').exists()).toBe(false)

    await wrapper.get('[data-test="current-error"] button').trigger('click')
    await flushPromises()

    expect(secondPageReads).toBe(2)
    expect(wrapper.get('h1').text()).toBe('5 Jan 2026 – 12 Jan 2026')
  })

  it('treats the first ended period as the answer and reads no older page', async () => {
    const list = vi.fn<BridgeHandler>((payload) => {
      const { page } = payload as { page: number }

      return success(
        page === 0
          ? { ...HISTORY_PAGE, content: [PAST_PERIOD], totalElements: 2, totalPages: 2 }
          : EMPTY_PAGE
      )
    })

    installMockBridge({
      'clock:now': () => success(NOW),
      'onCallPeriods:list': list
    })

    const { wrapper } = await mountCurrentPage()

    // Every older page is older than an ended period, so none can hold the one in progress.
    expect(wrapper.find('[data-test="no-current-period"]').exists()).toBe(true)
    expect(list.mock.calls).toHaveLength(1)
  })

  it('keeps loading while the walk still has future-only pages to read', async () => {
    let release: (() => void) | undefined

    installMockBridge({
      'clock:now': () => success(NOW),
      'incidents:list': () => success(NO_INCIDENTS),
      'onCallPeriods:list': (payload) => {
        const { page } = payload as { page: number }

        if (page === 0) {
          return success({
            ...HISTORY_PAGE,
            content: [SCHEDULED_PERIOD],
            totalElements: 2,
            totalPages: 2
          })
        }

        return new Promise((resolve) => {
          release = () =>
            resolve(
              success({ ...HISTORY_PAGE, content: [PAST_PERIOD], page: 1, totalElements: 2, totalPages: 2 })
            )
        })
      }
    })

    const { wrapper } = await mountCurrentPage()

    await flushPromises()

    expect(wrapper.text()).toContain('Loading…')
    expect(wrapper.find('[data-test="no-current-period"]').exists()).toBe(false)
    expect(wrapper.get('h1').text()).toBe('Current')
    expect(release).toBeDefined()

    release?.()
    await flushPromises()

    // The ended period completes the walk: nothing below it can be in progress, so the one future
    // period already read is the next handover.
    expect(wrapper.get('h1').text()).toBe('12 Jan 2026 – 19 Jan 2026')
  })

  it('says the clock could not be read, and reads it again on request', async () => {
    let clock = 0

    installMockBridge({
      'clock:now': () => {
        clock++

        return failure('INTERNAL', 'The clock is unavailable')
      },
      'onCallPeriods:list': () => success(HISTORY_PAGE)
    })

    const { wrapper } = await mountCurrentPage()

    // Nothing can be labelled without the clock, so the screen says why and offers the read again.
    expect(wrapper.get('[data-test="clock-error"]').text()).toContain('The clock could not be read')
    expect(wrapper.find('[data-test="no-current-period"]').exists()).toBe(false)
    expect(wrapper.find('.app-segments').exists()).toBe(false)

    await wrapper.get('[data-test="clock-error"] button').trigger('click')
    await flushPromises()

    expect(clock).toBe(2)
  })
})
