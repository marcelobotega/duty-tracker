import type { CalendarFeedEvent } from '~/contract/calendar-feed'
import type { IncidentLogInput } from '~/contract/incident'
import { isApiError, messageForError } from '~/api'
import { minutePart } from '~/utils/dates'

/**
 * What a preview's event becomes when a person turns it into an incident.
 *
 * The two halves are deliberate. The incident's window is the store's own text — whole minutes —
 * while the feed carries seconds (`contract/calendar-feed.ts`), so each end is cut to the minute it
 * starts in; the store cannot keep the rest and the incident screen would show a window it never
 * stored. The name is the event's summary, and an event with no summary at all becomes one the user
 * can recognise, because the incident operation refuses a blank name.
 */
export const UNTITLED_EVENT_NAME = 'On-call'

/** The summary as a screen writes it, and the name an incident takes from it. */
export function calendarFeedEventName(event: CalendarFeedEvent): string {
  const summary = event.summary.trim()

  return summary === '' ? UNTITLED_EVENT_NAME : summary
}

export function incidentFrom(
  event: CalendarFeedEvent,
  onCallPeriodId: number
): IncidentLogInput {
  return {
    onCallPeriodId,
    name: calendarFeedEventName(event),
    startDateTime: minutePart(event.startDateTime),
    endDateTime: minutePart(event.endDateTime)
  }
}

/** The heading and explanation an inline preview failure is shown with. */
export interface CalendarFeedFailure {
  readonly title: string
  readonly description: string
}

/**
 * The preview's failures, each with a message a person can act on. The four the ticket names —
 * loading, empty, authentication and fetch — are states of the screen, and authentication and fetch
 * share a code only when the difference would not change what the reader does; here it does, because
 * a revoked feed URL is regenerated and an unreachable one is retried.
 *
 * Every other code falls back to the operation's own message: the URL rule's complaints already say
 * what is wrong with the URL (`domain/calendar-feed-url.ts`).
 */
export function calendarFeedFailure(error: unknown): CalendarFeedFailure {
  if (isApiError(error)) {
    switch (error.code) {
      case 'CALENDAR_FEED_AUTHENTICATION':
        return {
          title: 'The feed refused the request',
          description:
            'The calendar feed no longer accepts this URL. Generate a new feed URL in incident.io and save it above.'
        }
      case 'CALENDAR_FEED_FETCH':
        return {
          title: 'The feed could not be fetched',
          description:
            'The app reached the network and the feed did not answer. Check the connection and try again.'
        }
      case 'CALENDAR_FEED_PARSE':
        return {
          title: 'The feed could not be read',
          description:
            'The feed answered, but its contents are not a calendar this app can read. Check that the URL is the ICS feed and not the incident.io page.'
        }
      case 'CALENDAR_FEED_NOT_CONFIGURED':
        return {
          title: 'No feed URL is saved',
          description: 'Save an incident.io calendar feed URL above, then preview it.'
        }
      case 'INVALID_CALENDAR_FEED_URL':
        return { title: 'The feed URL is not accepted', description: error.message }
      default:
        break
    }
  }

  return {
    title: 'The feed could not be previewed',
    description: messageForError(error)
  }
}
