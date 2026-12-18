import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { formatApiTimestampOf } from '../../../src/main/domain/api-timestamp'
import {
  parseCalendarFeed,
  type CalendarFeedEvent
} from '../../../src/main/domain/calendar-feed'
import { fixedClock } from '../../../src/main/domain/clock'
import { CalendarFeedParseError } from '../../../src/main/domain/errors'
import { parseLocalDateTime, type LocalDateTime } from '../../../src/main/domain/local-date-time'

/**
 * The calendar-feed parser's cases, one `.ics` file per case: the feed is the input, so it belongs in
 * `test/fixtures/calendar-feed/` where a reader can diff it against a real one.
 *
 * Every case pins the business zone: the clock is `2026-01-15T10:00:00Z`, whose Europe/Amsterdam
 * wall clock is 11:00.
 */

const FIXTURES = fileURLToPath(new URL('../../fixtures/calendar-feed/', import.meta.url))

const clock = fixedClock('2026-01-15T10:00:00Z')

function parse(name: string): CalendarFeedEvent[] {
  return parseCalendarFeed(readFileSync(`${FIXTURES}${name}.ics`, 'utf8'), clock)
}

const at = (text: string): LocalDateTime => parseLocalDateTime(text)

function occurrence(summary: string, start: string, end: string): CalendarFeedEvent {
  return { summary, startDateTime: at(start), endDateTime: at(end) }
}

/** The starts as the API spells them, which is what a diff against the app output reads. */
function starts(events: readonly CalendarFeedEvent[]): string[] {
  return events.map((event) => formatApiTimestampOf(event.startDateTime))
}

describe('the calendar feed parser', () => {
  it('reads a UTC event into the business wall clock', () => {
    // 08:00Z on 2026-01-10 is 09:00 in Amsterdam (CET), a week of on-call. The date and the hour
    // both have to move, so a parser that kept UTC fields would answer 08:00.
    expect(parse('utc-event')).toEqual([
      occurrence('On-call', '2026-01-10T09:00:00', '2026-01-17T09:00:00')
    ])
  })

  it('reads a floating event as the wall clock it names', () => {
    // A floating DTSTART has no zone at all: 09:00 means 09:00 in the business zone, not an instant
    // the machine's time zone could shift.
    expect(parse('floating-event')).toEqual([
      occurrence('Floating', '2026-01-10T09:00:00', '2026-01-10T17:00:00')
    ])
  })

  it('keeps the seconds an occurrence carries for a floating event', () => {
    expect(starts(parse('floating-with-seconds'))).toEqual(['2026-01-10T09:00:45'])
  })

  it('converts a TZID event through its own zone and daylight saving', () => {
    // 09:00 America/New_York on 2026-07-01 is EDT (UTC−4), so 13:00Z, which is 15:00 in Amsterdam
    // (CEST). A app that read the wall clock as if it were the business zone would answer 09:00.
    expect(parse('zoned-event-with-tzid')).toEqual([
      occurrence('NY On-call', '2026-07-01T15:00:00', '2026-07-01T23:00:00')
    ])
  })

  it('expands a daily recurrence, keeping the duration of each occurrence', () => {
    expect(parse('daily-recurrence')).toEqual([
      occurrence('Recurring', '2026-01-10T09:00:00', '2026-01-11T09:00:00'),
      occurrence('Recurring', '2026-01-11T09:00:00', '2026-01-12T09:00:00'),
      occurrence('Recurring', '2026-01-12T09:00:00', '2026-01-13T09:00:00')
    ])
  })

  it('expands a floating recurrence on the wall clock, not through daylight saving', () => {
    expect(starts(parse('floating-daily-recurrence'))).toEqual([
      '2026-01-10T08:00:00',
      '2026-01-11T08:00:00',
      '2026-01-12T08:00:00'
    ])
  })

  it('refuses a body that is not a calendar', () => {
    expect(() => parse('invalid')).toThrow(CalendarFeedParseError)
    expect(() => parse('invalid')).toThrow(/Failed to parse calendar feed/)
  })

  it('answers an empty list for a calendar with no VEVENT', () => {
    expect(parse('empty-calendar')).toEqual([])
  })

  it('caps the parsed occurrences at a thousand, keeping the first ones in order', () => {
    const events = parse('recurrence-cap')

    expect(events).toHaveLength(1000)
    // The feed's first occurrence is 2026-01-01 09:00 (08:00Z, CET) and the thousandth is 999 days
    // later, 2028-09-26 10:00 (08:00Z, CEST): the truncation keeps the head of the series.
    expect(starts(events).at(0)).toBe('2026-01-01T09:00:00')
    expect(starts(events).at(-1)).toBe('2028-09-26T10:00:00')
    expect(starts(events)).toEqual([...starts(events)].sort())
  })

  it.each(['minutely-recurrence', 'secondly-recurrence', 'hourly-recurrence'])(
    'drops the %s event before expanding it',
    (name) => {
      // A sub-daily rule inside the window is millions of occurrences; this parser drops it rather
      // than trusting the count.
      expect(parse(name)).toEqual([])
    }
  )

  it('drops an all-day event', () => {
    // The store's timestamps are wall-clock values with a time of day, so a `VALUE=DATE` event has
    // no place in the preview.
    expect(parse('all-day-event')).toEqual([])
  })

  it('keeps an event whose DTSTART names VALUE=DATE-TIME', () => {
    expect(parse('value-date-time')).toEqual([
      occurrence('Value date-time', '2026-01-10T08:00:00', '2026-01-10T16:00:00')
    ])
  })

  it('drops a VEVENT with no DTSTART', () => {
    expect(parse('no-dtstart')).toEqual([])
  })

  it('applies a same-series override and ignores an unrelated series', () => {
    // ical.js relates exceptions by recurrence id alone, so "Unrelated" — a different UID — would
    // otherwise rewrite the third occurrence's end (to 07:00). "Moved" is the same series and is
    // the replacement the preview should propose, with its own summary and range. `app/README.md`
    // records the recurrence rule this implements.
    expect(parse('recurrence-override')).toEqual([
      occurrence('Master', '2026-01-01T09:00:00', '2026-01-01T17:00:00'),
      occurrence('Moved', '2026-01-02T14:00:00', '2026-01-02T18:00:00'),
      occurrence('Master', '2026-01-03T09:00:00', '2026-01-03T17:00:00')
    ])
  })

  it('refuses a calendar whose recurrence rule is malformed', () => {
    // `ical.js` reads the recurrence rule lazily, so a malformed one fails at this parse boundary.
    expect(() => parse('malformed-recurrence')).toThrow(CalendarFeedParseError)
    expect(() => parse('malformed-recurrence')).toThrow(/Failed to parse calendar feed/)
  })

  it('answers nothing for an event before the window', () => {
    // app expanded every recurrence into `now − 1 year … now + 10 years`, so a one-off from 2024
    // outside that range was not in the set at all.
    expect(parse('event-before-window')).toEqual([])
  })

  it('answers nothing for an event after the window', () => {
    expect(parse('event-after-window')).toEqual([])
  })

  it('bounds the window on the seconds the clock carries', () => {
    // The clock is 11:00:30 Amsterdam, so the window opens a year earlier at 11:00:30. Both events
    // float at 11:00:15 and 11:00:45 that day: a window truncated to the minute would keep both.
    const events = parseCalendarFeed(
      readFileSync(`${FIXTURES}window-boundary.ics`, 'utf8'),
      fixedClock('2026-01-15T10:00:30Z')
    )

    expect(events.map((event) => event.summary)).toEqual(['One year ago, fifteen seconds after'])
  })

  it('skips a whole series that ends before the window', () => {
    expect(parse('recurrence-before-window')).toEqual([])
  })
})
