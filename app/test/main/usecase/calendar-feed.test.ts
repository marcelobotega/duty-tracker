import { describe, expect, it, vi } from 'vitest'
import type { CalendarFeedEvent } from '../../../src/main/domain/calendar-feed'
import { fixedClock } from '../../../src/main/domain/clock'
import { parseLocalDateTime } from '../../../src/main/domain/local-date-time'
import {
  CalendarFeedAuthenticationError,
  CalendarFeedFetchError,
  CalendarFeedParseError
} from '../../../src/main/domain/errors'
import type { CalendarFeedGateway } from '../../../src/main/gateway/calendar-feed'
import {
  MAX_PREVIEW_EVENTS,
  previewCalendarFeed
} from '../../../src/main/usecase/calendar-feed'
import { refusal } from '../support/app-error'

/**
 * The preview operation uses a fixed clock, so "now" in Amsterdam
 * is 2026-01-15 11:00 and the past year starts 2025-01-15 11:00.
 */

const FEED_URL = 'https://app.incident.io/feed.ics'
const CLOCK = fixedClock('2026-01-15T10:00:00Z')

function feedEvent(startDateTime: string, summary = startDateTime): CalendarFeedEvent {
  const value = parseLocalDateTime(startDateTime)

  return { summary, startDateTime: value, endDateTime: value }
}

const profilesWith = (calendarFeedUrl: string | null | undefined) => ({
  find: () => (calendarFeedUrl === undefined ? undefined : { calendarFeedUrl })
})

describe('the calendar feed preview use case', () => {
  it('refuses a store with no profile before it validates or fetches anything', async () => {
    const feed = { fetch: vi.fn() }
    const parse = vi.fn()

    const preview = previewCalendarFeed(profilesWith(undefined), CLOCK, feed, parse)

    expect((await refusal(preview)).code).toBe('CALENDAR_FEED_NOT_CONFIGURED')
    expect(feed.fetch).not.toHaveBeenCalled()
    expect(parse).not.toHaveBeenCalled()
  })

  it('refuses a profile with no feed URL, as for an absent one', async () => {
    const feed = { fetch: vi.fn() }

    const preview = previewCalendarFeed(profilesWith(null), CLOCK, feed, vi.fn())

    expect((await refusal(preview)).code).toBe('CALENDAR_FEED_NOT_CONFIGURED')
    expect(feed.fetch).not.toHaveBeenCalled()
  })

  it('refuses an invalid URL before the request leaves', async () => {
    const feed = { fetch: vi.fn() }

    const preview = previewCalendarFeed(
      profilesWith('http://app.incident.io/feed.ics'),
      CLOCK,
      feed,
      vi.fn()
    )

    expect((await refusal(preview)).code).toBe('INVALID_CALENDAR_FEED_URL')
    expect(feed.fetch).not.toHaveBeenCalled()
  })

  it('fetches the stored URL once and hands the document to the parser with the clock', async () => {
    const feed: CalendarFeedGateway = { fetch: vi.fn(async () => 'ICS-DATA') }
    const parse = vi.fn(() => [])

    await previewCalendarFeed(profilesWith(FEED_URL), CLOCK, feed, parse)()

    expect(feed.fetch).toHaveBeenCalledTimes(1)
    expect(feed.fetch).toHaveBeenCalledWith(FEED_URL)
    expect(parse).toHaveBeenCalledTimes(1)
    expect(parse).toHaveBeenCalledWith('ICS-DATA', CLOCK)
  })

  it.each([
    new CalendarFeedAuthenticationError(),
    new CalendarFeedFetchError('Calendar feed upstream returned HTTP 500'),
    new CalendarFeedParseError('Failed to parse calendar feed: broken')
  ])('surfaces the gateway and parser failures as their own codes', async (failure) => {
    const feed: CalendarFeedGateway = {
      fetch: vi.fn(async () => {
        throw failure
      })
    }

    const error = await refusal(previewCalendarFeed(profilesWith(FEED_URL), CLOCK, feed, vi.fn()))

    expect(error).toBe(failure)
    expect(error.code).toBe(failure.code)
  })

  it('splits the events into what is ahead and the past year, dropping the rest', async () => {
    const parse = vi.fn(() => [
      feedEvent('2026-01-10T09:00:00', 'Past'),
      feedEvent('2026-01-20T09:00:00', 'Upcoming'),
      feedEvent('2024-12-01T09:00:00', 'Too old'),
      // The two boundary values: exactly now is upcoming, a second earlier is past.
      feedEvent('2026-01-15T11:00:00', 'Now'),
      feedEvent('2026-01-15T10:59:59', 'Just before')
    ])

    const preview = await previewCalendarFeed(
      profilesWith(FEED_URL),
      CLOCK,
      { fetch: async () => 'ICS-DATA' },
      parse
    )()

    expect(preview.upcoming.map((event) => event.summary)).toEqual(['Now', 'Upcoming'])
    expect(preview.past.map((event) => event.summary)).toEqual(['Just before', 'Past'])
  })

  it('keeps the seconds of the clock on the split boundary', async () => {
    // At 11:00:30 Amsterdam, an event at 11:00:45 is ahead and one at 11:00:15 is behind. A clock
    // truncated to the minute would call both of them upcoming.
    const parse = () => [
      feedEvent('2026-01-15T11:00:45', 'Later this minute'),
      feedEvent('2026-01-15T11:00:15', 'Earlier this minute')
    ]

    const preview = await previewCalendarFeed(
      profilesWith(FEED_URL),
      fixedClock('2026-01-15T10:00:30Z'),
      { fetch: async () => 'ICS-DATA' },
      parse
    )()

    expect(preview.upcoming.map((event) => event.summary)).toEqual(['Later this minute'])
    expect(preview.past.map((event) => event.summary)).toEqual(['Earlier this minute'])
  })

  it('answers each list in its own order: soonest first, most recent first', async () => {
    const parse = () => [
      feedEvent('2026-03-01T09:00:00', 'March'),
      feedEvent('2026-02-01T09:00:00', 'February'),
      feedEvent('2025-12-01T09:00:00', 'December'),
      feedEvent('2025-06-01T09:00:00', 'June')
    ]

    const preview = await previewCalendarFeed(
      profilesWith(FEED_URL),
      CLOCK,
      { fetch: async () => 'ICS-DATA' },
      parse
    )()

    expect(preview.upcoming.map((event) => event.summary)).toEqual(['February', 'March'])
    expect(preview.past.map((event) => event.summary)).toEqual(['December', 'June'])
  })

  it('keeps a hundred events per list', async () => {
    const events = Array.from({ length: 300 }, (_value, index) => {
      const day = String((index % 28) + 1).padStart(2, '0')
      const month = String(Math.floor(index / 28) + 2).padStart(2, '0')

      return index % 2 === 0
        ? feedEvent(`2026-${month}-${day}T09:00:00`, `upcoming-${index}`)
        : feedEvent(`2025-${month}-${day}T09:00:00`, `past-${index}`)
    })

    const preview = await previewCalendarFeed(
      profilesWith(FEED_URL),
      CLOCK,
      { fetch: async () => 'ICS-DATA' },
      () => events
    )()

    expect(preview.upcoming).toHaveLength(MAX_PREVIEW_EVENTS)
    expect(preview.past).toHaveLength(MAX_PREVIEW_EVENTS)
  })

  it('answers the event as the response shape, field for field', async () => {
    const parsed = feedEvent('2026-02-01T09:00:00', 'On-call')

    const preview = await previewCalendarFeed(
      profilesWith(FEED_URL),
      CLOCK,
      { fetch: async () => 'ICS-DATA' },
      () => [parsed]
    )()

    expect(preview.upcoming).toEqual([
      { startDateTime: '2026-02-01T09:00:00', endDateTime: '2026-02-01T09:00:00', summary: 'On-call' }
    ])
    expect(preview.past).toEqual([])
  })
})
