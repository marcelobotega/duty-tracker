import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fixedClock } from '../../../src/main/domain/clock'
import {
  CalendarFeedAuthenticationError,
  CalendarFeedFetchError
} from '../../../src/main/domain/errors'
import type { CalendarFeedGateway } from '../../../src/main/gateway/calendar-feed'
import { registerOperations } from '../../../src/main/ipc'
import { createHandlers } from '../../../src/main/ipc/handlers'
import type { Store } from '../../../src/main/store'
import { createBridge } from '../../../src/preload/bridge'
import { TempStore } from '../store/temp-store'
import { FakeRegistrar } from './fake-registrar'
import { ignoreTheme } from '../support/theme'

/**
 * `calendarFeed:preview` end to end, minus Electron: a real store, the real parser over a stored
 * `.ics` fixture, the real schemas, and a fake gateway where the network would be. The clock is
 * before the fixture's 10 January events, so they are the `upcoming` list.
 */

const FEED_URL = 'https://app.incident.io/feed.ics'
const CALENDAR = readFileSync(
  fileURLToPath(new URL('../../fixtures/calendar-feed/daily-recurrence.ics', import.meta.url)),
  'utf8'
)

describe('the calendarFeed:preview operation', () => {
  let temp: TempStore
  let store: Store
  let registrar: FakeRegistrar
  let fetched: string[]
  let feed: CalendarFeedGateway

  function register(clock = fixedClock('2025-12-01T10:00:00Z')): void {
    registerOperations(registrar, createHandlers(store, clock, feed, ignoreTheme))
  }

  beforeEach(() => {
    temp = new TempStore()
    store = temp.open()
    registrar = new FakeRegistrar()
    fetched = []
    feed = {
      fetch: async (url) => {
        fetched.push(url)

        return CALENDAR
      }
    }
    register()
  })

  afterEach(() => {
    temp.dispose()
  })

  it('answers CALENDAR_FEED_NOT_CONFIGURED for the seeded profile, which has no feed URL', async () => {
    const answer = await registrar.invoke('calendarFeed:preview')

    expect(answer).toEqual({
      ok: false,
      error: {
        code: 'CALENDAR_FEED_NOT_CONFIGURED',
        message: 'No calendar feed URL is configured in the engineer profile'
      }
    })
    expect(fetched).toEqual([])
  })

  it('fetches the profile URL and answers both lists the parser produced', async () => {
    store.database.run('UPDATE engineer_profile SET calendar_feed_url = ?', FEED_URL)

    const answer = await registrar.invoke('calendarFeed:preview')

    expect(answer).toEqual({
      ok: true,
      data: {
        upcoming: [
          {
            startDateTime: '2026-01-10T09:00:00',
            endDateTime: '2026-01-11T09:00:00',
            summary: 'Recurring'
          },
          {
            startDateTime: '2026-01-11T09:00:00',
            endDateTime: '2026-01-12T09:00:00',
            summary: 'Recurring'
          },
          {
            startDateTime: '2026-01-12T09:00:00',
            endDateTime: '2026-01-13T09:00:00',
            summary: 'Recurring'
          }
        ],
        past: []
      }
    })
    expect(fetched).toEqual([FEED_URL])
  })

  it('carries the two feed failures as their own codes, never INTERNAL', async () => {
    store.database.run('UPDATE engineer_profile SET calendar_feed_url = ?', FEED_URL)

    feed = {
      fetch: async () => {
        throw new CalendarFeedAuthenticationError()
      }
    }
    register()

    expect(await registrar.invoke('calendarFeed:preview')).toEqual({
      ok: false,
      error: {
        code: 'CALENDAR_FEED_AUTHENTICATION',
        message:
          'The calendar feed URL was rejected by the upstream server. Please check the URL in your profile.'
      }
    })

    feed = {
      fetch: async () => {
        throw new CalendarFeedFetchError('Failed to fetch calendar feed')
      }
    }
    register()

    expect(await registrar.invoke('calendarFeed:preview')).toEqual({
      ok: false,
      error: { code: 'CALENDAR_FEED_FETCH', message: 'Failed to fetch calendar feed' }
    })
  })

  it('reports an unparsable feed as CALENDAR_FEED_PARSE', async () => {
    store.database.run('UPDATE engineer_profile SET calendar_feed_url = ?', FEED_URL)
    feed = { fetch: async () => 'not a calendar' }
    register()

    const answer = await registrar.invoke('calendarFeed:preview')

    expect(answer.ok).toBe(false)
    expect(answer.ok ? undefined : answer.error.code).toBe('CALENDAR_FEED_PARSE')
  })

  it('refuses a payload for an operation that takes none', async () => {
    await expect(registrar.invoke('calendarFeed:preview', { url: FEED_URL })).resolves.toEqual({
      ok: false,
      error: {
        code: 'VALIDATION_FAILED',
        message: 'The request did not pass validation.',
        details: [{ field: '', message: 'Invalid input: expected void, received object' }]
      }
    })
  })

  it('answers over the real preload bridge, which is the call the window makes', async () => {
    store.database.run('UPDATE engineer_profile SET calendar_feed_url = ?', FEED_URL)
    const bridge = createBridge((channel, payload) => registrar.invoke(channel, payload), () => () => {})

    const answer = await bridge.calendarFeed.preview()

    expect(answer.ok).toBe(true)
    expect(answer.ok ? answer.data.upcoming : []).toHaveLength(3)
  })
})
