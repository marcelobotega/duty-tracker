import type { CalendarFeedEvent, CalendarFeedPreview } from '../../contract/calendar-feed'
import { formatApiTimestampOf } from '../domain/api-timestamp'
import { addWallClockYears, type CalendarFeedEvent as ParsedEvent } from '../domain/calendar-feed'
import { validateCalendarFeedUrl } from '../domain/calendar-feed-url'
import { businessWallClockWithSeconds, type Clock } from '../domain/clock'
import { CalendarFeedNotConfiguredError } from '../domain/errors'
import { compareLocalDateTimes } from '../domain/local-date-time'
import type { CalendarFeedGateway } from '../gateway/calendar-feed'

/**
 * `previewCalendarFeed`: the profile's feed URL, fetched, parsed and split into the
 * events still to come and the ones of the past year.
 *
 * The refusal order is deliberate. A store with no profile, or a profile with no URL, is
 * `CALENDAR_FEED_NOT_CONFIGURED` before anything is validated or fetched when the URL is absent;
 * then the URL rule runs (the gateway runs it again before its request);
 * then the feed's own failures surface with the code the gateway or the parser raised. Nothing here
 * invents a message: errors carry their messages through to the screen.
 *
 * An event that starts exactly now is upcoming. The date-time values are compared rather than their
 * text, and "now" keeps the seconds from the injected clock.
 */

/** The maximum number of events in each of the two lists. */
export const MAX_PREVIEW_EVENTS = 100

/**
 * The past window is one year: subtracting twelve months clamps 29 February to the 28th.
 */
export const PAST_YEARS = 1

/** The one profile field the preview reads; `store.profile` satisfies it. */
export interface CalendarFeedProfileReader {
  find(): { readonly calendarFeedUrl: string | null } | undefined
}

/** Parser interface, so a use-case test can return events instead of an ICS document. */
export type CalendarFeedParser = (ics: string, clock: Clock) => readonly ParsedEvent[]

export function previewCalendarFeed(
  profiles: CalendarFeedProfileReader,
  clock: Clock,
  feed: CalendarFeedGateway,
  parse: CalendarFeedParser
) {
  return async (): Promise<CalendarFeedPreview> => {
    const url = profiles.find()?.calendarFeedUrl ?? null

    if (url === null) {
      throw new CalendarFeedNotConfiguredError()
    }

    validateCalendarFeedUrl(url)

    const events = parse(await feed.fetch(url), clock)
    const now = businessWallClockWithSeconds(clock.nowInstant())
    const pastCutoff = addWallClockYears(now, -PAST_YEARS)

    return {
      upcoming: events
        .filter((event) => compareLocalDateTimes(event.startDateTime, now) >= 0)
        .sort(compareStarts)
        .slice(0, MAX_PREVIEW_EVENTS)
        .map(toEventResponse),
      past: events
        .filter(
          (event) =>
            compareLocalDateTimes(event.startDateTime, now) < 0 &&
            compareLocalDateTimes(event.startDateTime, pastCutoff) >= 0
        )
        .sort((right, left) => compareStarts(left, right))
        .slice(0, MAX_PREVIEW_EVENTS)
        .map(toEventResponse)
    }
  }
}

/** The feed operation as the handler map reads it, wired to the profile, clock, gateway and parser. */
export function createCalendarFeedHandlers(
  profiles: CalendarFeedProfileReader,
  clock: Clock,
  feed: CalendarFeedGateway,
  parse: CalendarFeedParser
) {
  return {
    'calendarFeed:preview': previewCalendarFeed(profiles, clock, feed, parse)
  }
}

/** Compares start date-times, which determines the order of both lists. */
function compareStarts(left: ParsedEvent, right: ParsedEvent): number {
  return compareLocalDateTimes(left.startDateTime, right.startDateTime)
}

/** The response's text: the API's timestamp, seconds included, which the store never sees. */
function toEventResponse(event: ParsedEvent): CalendarFeedEvent {
  return {
    startDateTime: formatApiTimestampOf(event.startDateTime),
    endDateTime: formatApiTimestampOf(event.endDateTime),
    summary: event.summary
  }
}
