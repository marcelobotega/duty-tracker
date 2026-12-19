import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { CalendarFeedLastRun, CalendarFeedPreview } from '../../src/contract/calendar-feed'
import type { EngineerProfile } from '../../src/contract/profile'
import type { WailsOperationName } from '~/bridge/operationNames'
import type { Result } from '../../src/contract/result'
import SettingsFeedPage from '~/pages/SettingsFeedPage.vue'
import { appRoutes } from '~/router'
import { toast } from '~/toast'
import { appPlugins } from './support/app'
import { HISTORY_PAGE, NOW, PROFILE, SCHEDULED_PERIOD } from './support/data'
import { failure, recording, success } from './support/mock-bridge'
import { installOperationsBridge } from './support/bridge'

const FEED_URL = 'https://app.incident.io/feed.ics'

const PREVIEW: CalendarFeedPreview = {
  upcoming: [
    {
      startDateTime: '2026-01-07T02:00:30',
      endDateTime: '2026-01-07T04:00:45',
      summary: 'Primary on-call'
    }
  ],
  past: [
    {
      startDateTime: '2026-01-05T16:00:00',
      endDateTime: '2026-01-06T09:00:00',
      summary: 'Backup'
    }
  ]
}

const EMPTY_FEED: CalendarFeedPreview = { upcoming: [], past: [] }
const LAST_RUN: CalendarFeedLastRun = {
  ranAt: '2026-01-05T13:00',
  imported: 2,
  updated: 1,
  skipped: 3
}

/** An answer a test can give, sync or not: the loading state needs one that settles later. */
type Answer = (payload: unknown) => Result<unknown> | Promise<Result<unknown>>

/** The bridge the screen needs, with one answer per test overridden. */
function answers(
  extra: Partial<Record<WailsOperationName, Answer>> = {}
): Partial<Record<WailsOperationName, Answer>> {
  return {
    'clock:now': () => success(NOW),
    'onCallPeriods:list': () => success(HISTORY_PAGE),
    'profile:get': () => success({ ...PROFILE, calendarFeedUrl: FEED_URL }),
    'calendarFeed:preview': () => success(PREVIEW),
    'calendarFeed:lastRun': () => success(LAST_RUN),
    ...extra
  }
}

async function mountSettingsFeedPage(
  extra: Partial<Record<WailsOperationName, Answer>> = {}
): Promise<Awaited<ReturnType<typeof mount>>> {
  const handlers = answers(extra)

  installOperationsBridge(async (channel, payload) => {
    const handler = handlers[channel]

    if (handler === undefined) {
      throw new Error(`the renderer stub does not answer ${channel}`)
    }

    return handler(payload)
  })

  const router = createRouter({ history: createMemoryHistory(), routes: appRoutes })

  await router.push('/')
  await router.isReady()

  const wrapper = mount(SettingsFeedPage, {
    global: { plugins: appPlugins([router]) },
    attachTo: document.body
  })

  await flushPromises()

  return wrapper
}

function feedUrlInput(wrapper: Awaited<ReturnType<typeof mount>>) {
  return wrapper.get('[data-test="feed-url"]')
}

afterEach(() => {
  toast.queue.dismiss()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('the calendar feed screen', () => {
  it('pre-fills the profile\'s URL and previews the events by local time', async () => {
    const wrapper = await mountSettingsFeedPage()

    expect((feedUrlInput(wrapper).element as HTMLInputElement).value).toBe(FEED_URL)
    expect(wrapper.text()).toContain('7 Jan 2026 02:00')
    expect(wrapper.text()).toContain('Primary on-call')
    expect(wrapper.text()).toContain('5 Jan 2026 16:00')
    expect(wrapper.text()).toContain('Backup')
  })

  it('shows the last sync summary from the operation', async () => {
    const wrapper = await mountSettingsFeedPage()

    expect(wrapper.get('[data-test="last-sync"]').text()).toBe(
      'Last sync 5 Jan 2026 13:00 · 2 imported · 1 updated · 3 skipped'
    )
  })

  it('shows the never-ran copy when the last-run timestamp is empty', async () => {
    const wrapper = await mountSettingsFeedPage({
      'calendarFeed:lastRun': () => success({ ...LAST_RUN, ranAt: '' })
    })

    expect(wrapper.get('[data-test="last-sync"]').text()).toBe('No sync has run yet.')
  })

  it('re-reads the last sync summary after a successful Refresh', async () => {
    let reads = 0
    const lastRun = vi.fn<Answer>(() => {
      reads++
      return success({ ...LAST_RUN, imported: reads })
    })
    const wrapper = await mountSettingsFeedPage({
      'calendarFeed:lastRun': lastRun,
      'calendarFeed:sync': () => success({ imported: 0, updated: 1, skipped: 0 })
    })
    expect(lastRun).toHaveBeenCalledTimes(1)

    await wrapper.get('[data-test="refresh-feed"]').trigger('click')
    await vi.waitFor(() => {
      expect(lastRun).toHaveBeenCalledTimes(2)
      expect(wrapper.get('[data-test="last-sync"]').text()).toContain('2 imported')
    })

    expect(wrapper.get('[data-test="last-sync"]').text()).toBe(
      'Last sync 5 Jan 2026 13:00 · 2 imported · 1 updated · 3 skipped'
    )
  })

  it('saves a typed URL when the field is left, which is where the preview reads it', async () => {
    const otherUrl = 'https://app.incident.io/other.ics'
    const update = recording(success<EngineerProfile>({ ...PROFILE, calendarFeedUrl: otherUrl }))
    const wrapper = await mountSettingsFeedPage({ 'profile:update': update })

    await feedUrlInput(wrapper).setValue(otherUrl)
    await feedUrlInput(wrapper).trigger('change')
    await flushPromises()

    // The request is the one field this screen owns; the operation keeps every value it omits.
    expect(update).toHaveBeenCalledWith({ calendarFeedUrl: otherUrl })
  })

  it('shows the operation\'s complaint under the URL input', async () => {
    const wrapper = await mountSettingsFeedPage({
      'profile:update': () =>
        failure('VALIDATION_FAILED', 'The request is invalid', [
          { field: 'calendarFeedUrl', message: 'Calendar feed URL host must be app.incident.io' }
        ])
    })

    await feedUrlInput(wrapper).setValue('https://example.com/feed.ics')
    await feedUrlInput(wrapper).trigger('change')
    await flushPromises()

    expect(wrapper.text()).toContain('Calendar feed URL host must be app.incident.io')
  })

  it('says it is fetching while the preview is on its way', async () => {
    let release: ((result: Result<unknown>) => void) | undefined

    const wrapper = await mountSettingsFeedPage({
      'calendarFeed:preview': () =>
        new Promise<Result<unknown>>((resolve) => {
          release = resolve
        })
    })

    expect(wrapper.find('[data-test="feed-loading"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="feed-empty"]').exists()).toBe(false)

    release?.({ ok: true, data: PREVIEW })
    await flushPromises()

    expect(wrapper.find('[data-test="feed-loading"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('Primary on-call')
  })

  it('re-reads under the URL field, with the previous preview up and Refresh held', async () => {
    let reads = 0
    let release: ((result: Result<unknown>) => void) | undefined
    const sync = recording(success({ imported: 0, skipped: 0 }))

    const wrapper = await mountSettingsFeedPage({
      'calendarFeed:sync': sync,
      'calendarFeed:preview': () => {
        reads++

        // The first answer lands; the re-read is the one a Refresh asks for.
        return reads === 1
          ? success(PREVIEW)
          : new Promise<Result<unknown>>((resolve) => {
            release = resolve
          })
      }
    })

    expect(wrapper.text()).toContain('Primary on-call')

    await wrapper.get('[data-test="refresh-feed"]').trigger('click')
    await flushPromises()

    // The line is under the field, the previous preview stays, and the control that asked is held.
    expect(wrapper.get('[data-test="feed-loading"]').text()).toBe('Fetching the feed…')
    expect(wrapper.text()).toContain('Primary on-call')
    expect(wrapper.get('[data-test="refresh-feed"]').attributes('aria-busy')).toBe('true')

    release?.(success(PREVIEW))
    await flushPromises()

    expect(wrapper.find('[data-test="feed-loading"]').exists()).toBe(false)
    expect(sync).toHaveBeenCalledTimes(1)
  })

  it('reports one import toast with imported and skipped counts', async () => {
    const list = recording(success(HISTORY_PAGE))
    const wrapper = await mountSettingsFeedPage({
      'onCallPeriods:list': list,
      'calendarFeed:sync': () => success({ imported: 3, skipped: 1 })
    })

    await wrapper.get('[data-test="refresh-feed"]').trigger('click')
    await flushPromises()

    expect(toast.queue.toasts()).toEqual([
      expect.objectContaining({
        title: 'Imported 3 on-call periods from incident.io · 1 skipped',
        type: 'success'
      })
    ])
    expect(list.mock.calls.length).toBeGreaterThanOrEqual(2)
  })

  it('keeps a no-op sync silent', async () => {
    const wrapper = await mountSettingsFeedPage({
      'calendarFeed:sync': () => success({ imported: 0, skipped: 3 })
    })

    await wrapper.get('[data-test="refresh-feed"]').trigger('click')
    await flushPromises()

    expect(toast.queue.toasts()).toEqual([])
  })

  it('toasts a sync failure and still refetches the preview', async () => {
    let previews = 0
    const wrapper = await mountSettingsFeedPage({
      'calendarFeed:sync': () => Promise.reject(new Error('The sync failed')),
      'calendarFeed:preview': () => {
        previews++

        return success(PREVIEW)
      }
    })

    await wrapper.get('[data-test="refresh-feed"]').trigger('click')
    await flushPromises()

    expect(previews).toBe(2)
    expect(toast.queue.toasts()).toEqual([
      expect.objectContaining({
        title: 'Failed to sync the calendar feed',
        description: 'The sync failed',
        type: 'error'
      })
    ])
  })

  it('says both lists are empty in the state vocabulary’s own words', async () => {
    const wrapper = await mountSettingsFeedPage({
      'calendarFeed:preview': () => success(EMPTY_FEED)
    })

    await vi.waitFor(() =>
      expect(wrapper.get('[data-test="feed-empty"]').text()).toBe(
        'No upcoming events. No events in the past year.'
      )
    )
  })

  it('offers `Refresh` exactly once beside the field, and the failure as `Try again`', async () => {
    const wrapper = await mountSettingsFeedPage()
    const refreshes = wrapper.findAll('button').filter((button) => button.text() === 'Refresh')

    expect(refreshes).toHaveLength(1)

    const failed = await mountSettingsFeedPage({
      'calendarFeed:preview': () => failure('CALENDAR_FEED_FETCH', 'Failed to fetch calendar feed')
    })

    await vi.waitFor(() =>
      expect(failed.get('[data-test="retry-feed"]').text()).toBe('Try again')
    )
    // The field's `Refresh` is still the one re-read beside the URL; the alert's way back is
    // `Try again`, the same action in the failure's own words.
    expect(
      failed.findAll('button').filter((button) => button.text() === 'Refresh')
    ).toHaveLength(1)
  })

  it('tells an authentication failure apart from a fetch failure', async () => {
    const refused = await mountSettingsFeedPage({
      'calendarFeed:preview': () =>
        failure('CALENDAR_FEED_AUTHENTICATION', 'Calendar feed authentication failed')
    })

    await vi.waitFor(() =>
      expect(refused.get('[data-test="feed-error"]').text()).toContain(
        'The feed refused the request'
      )
    )

    const unreachable = await mountSettingsFeedPage({
      'calendarFeed:preview': () =>
        failure('CALENDAR_FEED_FETCH', 'Failed to fetch calendar feed')
    })

    await vi.waitFor(() =>
      expect(unreachable.get('[data-test="feed-error"]').text()).toContain(
        'The feed could not be fetched'
      )
    )
  })

  it('creates an incident on the current period at the store\'s minute precision', async () => {
    const log = recording(success({}))
    const wrapper = await mountSettingsFeedPage({ 'incidents:log': log })

    await wrapper.get('[data-test="add-event"]').trigger('click')
    await flushPromises()

    expect(log).toHaveBeenCalledWith({
      onCallPeriodId: 1,
      name: 'Primary on-call',
      startDateTime: '2026-01-07T02:00',
      endDateTime: '2026-01-07T04:00'
    })
  })

  it('cannot add an event when there is no current period to log it against', async () => {
    const log = recording(success({}))
    const wrapper = await mountSettingsFeedPage({
      'onCallPeriods:list': () =>
        success({ content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 }),
      'incidents:log': log
    })

    expect(wrapper.get('[data-test="no-current-period"]').text()).toContain(
      'no current on-call period'
    )
    expect(wrapper.get('[data-test="add-event"]').attributes('disabled')).toBeDefined()

    await wrapper.get('[data-test="add-event"]').trigger('click')
    await flushPromises()

    expect(log).not.toHaveBeenCalled()
  })

  it('offers an upcoming event too: there is no future rule', async () => {
    const log = recording(success({}))
    const wrapper = await mountSettingsFeedPage({
      'calendarFeed:preview': () =>
        success({
          upcoming: [
            {
              startDateTime: '2026-01-08T02:00:00',
              endDateTime: '2026-01-08T04:00:00',
              summary: 'Still ahead'
            }
          ],
          past: PREVIEW.past
        }),
      'incidents:log': log
    })

    expect(wrapper.find('[data-test="not-loggable"]').exists()).toBe(false)
    expect(wrapper.get('[data-test="upcoming-event"]').find('[data-test="add-event"]').exists()).toBe(
      true
    )
    expect(wrapper.get('[data-test="past-event"]').find('[data-test="add-event"]').exists()).toBe(
      true
    )
  })

  it('logs an event against a period that has not started', async () => {
    const log = recording(success({}))
    const wrapper = await mountSettingsFeedPage({
      'onCallPeriods:list': () =>
        success({ content: [SCHEDULED_PERIOD], page: 0, size: 20, totalElements: 1, totalPages: 1 }),
      'incidents:log': log
    })

    expect(wrapper.find('[data-test="no-current-period"]').exists()).toBe(false)
    expect(wrapper.get('[data-test="add-event"]').attributes('disabled')).toBeUndefined()

    await wrapper.get('[data-test="add-event"]').trigger('click')
    await flushPromises()

    expect(log).toHaveBeenCalledWith({
      onCallPeriodId: SCHEDULED_PERIOD.id,
      name: 'Primary on-call',
      startDateTime: '2026-01-07T02:00',
      endDateTime: '2026-01-07T04:00'
    })
  })

  it('asks for a feed URL instead of reading one when the profile holds none', async () => {
    const preview = recording(success(PREVIEW))
    const wrapper = await mountSettingsFeedPage({
      'profile:get': () => success({ ...PROFILE, calendarFeedUrl: null }),
      'calendarFeed:preview': preview
    })

    expect(wrapper.get('[data-test="no-feed-url"]').text()).toBe(
      'Save a calendar feed URL to preview its events.'
    )
    expect(preview).not.toHaveBeenCalled()
  })
})
