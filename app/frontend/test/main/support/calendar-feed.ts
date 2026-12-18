import type { CalendarFeedGateway } from '../../../src/main/gateway/calendar-feed'

/**
 * The feed for the suites that are not about it. `createHandlers` takes the gateway as a parameter so
 * no test can reach the network by accident; a suite that invokes `calendarFeed:preview` without
 * meaning to fails here instead of hanging on a socket.
 */
export const unavailableCalendarFeed: CalendarFeedGateway = {
  fetch: () => Promise.reject(new Error('this suite must not fetch a calendar feed'))
}
