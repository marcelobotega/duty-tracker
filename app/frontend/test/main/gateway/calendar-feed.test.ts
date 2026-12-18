import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CalendarFeedAuthenticationError,
  CalendarFeedFetchError
} from '../../../src/main/domain/errors'
import {
  CONNECT_TIMEOUT_MS,
  MAX_BODY_BYTES,
  READ_TIMEOUT_MS,
  createHttpCalendarFeedGateway,
  type FetchImplementation
} from '../../../src/main/gateway/calendar-feed'
import { refusal } from '../support/app-error'

/**
 * `HttpCalendarFeedGatewayTest`, implemented. `fetch` is the seam, so every case answers a `Response` the
 * way the upstream would instead of standing up a server.
 */

const FEED_URL = 'https://app.incident.io/feed.ics'

interface Call {
  readonly url: string
  readonly signal: AbortSignal
  readonly redirect: string
}

function fakeFetch(...responses: (Response | Promise<Response>)[]): {
  fetch: FetchImplementation
  calls: Call[]
} {
  const calls: Call[] = []
  let index = 0

  const fetchImplementation: FetchImplementation = (url, init) => {
    calls.push({ url, signal: init.signal, redirect: init.redirect })
    const response = responses[index] ?? responses[responses.length - 1]!
    index += 1

    return Promise.resolve(response)
  }

  return { fetch: fetchImplementation, calls }
}

function gateway(...responses: (Response | Promise<Response>)[]) {
  const fake = fakeFetch(...responses)

  return { ...fake, feed: createHttpCalendarFeedGateway(fake.fetch) }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('the calendar feed gateway', () => {
  it('answers the body of the upstream response', async () => {
    const { feed } = gateway(new Response('BEGIN:VCALENDAR', { status: 200 }))

    await expect(feed.fetch(FEED_URL)).resolves.toBe('BEGIN:VCALENDAR')
  })

  it('refuses an invalid URL before it makes a request', async () => {
    const { feed, calls } = gateway(new Response('unused'))

    expect((await refusal(() => feed.fetch('http://app.incident.io/feed.ics'))).code).toBe(
      'INVALID_CALENDAR_FEED_URL'
    )
    expect(calls).toEqual([])
  })

  it('never follows a redirect, and reports it as a fetch failure', async () => {
    // A redirect is refused outright, and not following one is also what keeps a redirect to a
    // private address from being requested.
    const { feed, calls } = gateway(
      new Response(null, { status: 302, headers: { location: 'https://127.0.0.1/feed.ics' } })
    )

    const error = await refusal(() => feed.fetch(FEED_URL))

    expect(error).toBeInstanceOf(CalendarFeedFetchError)
    expect(error.message).toBe('Calendar feed redirects are not allowed')
    expect(calls[0]?.redirect).toBe('manual')
  })

  it.each([401, 403, 404])('reports upstream HTTP %i as the authentication failure', async (status) => {
    const { feed } = gateway(new Response(null, { status }))

    const error = await refusal(() => feed.fetch(FEED_URL))

    expect(error).toBeInstanceOf(CalendarFeedAuthenticationError)
    expect(error.code).toBe('CALENDAR_FEED_AUTHENTICATION')
    // This message is shown verbatim on the screen.
    expect(error.message).toBe(
      'The calendar feed URL was rejected by the upstream server. Please check the URL in your profile.'
    )
  })

  it('aborts a response it refuses to read, so the connection is released', async () => {
    const { feed, calls } = gateway(new Response('unread body', { status: 500 }))

    await refusal(() => feed.fetch(FEED_URL))

    // The body of a refused response is never consumed; aborting is what releases the socket
    // instead of leaving it to the upstream's own timeout.
    expect(calls[0]?.signal.aborted).toBe(true)
  })

  it.each([400, 429, 500, 503])('reports upstream HTTP %i as a fetch failure', async (status) => {
    const { feed } = gateway(new Response(null, { status }))

    const error = await refusal(() => feed.fetch(FEED_URL))

    expect(error).toBeInstanceOf(CalendarFeedFetchError)
    expect(error.message).toBe(`Calendar feed upstream returned HTTP ${status}`)
  })

  it('refuses a declared body larger than the cap without reading it', async () => {
    const { feed } = gateway(
      new Response('x', {
        status: 200,
        headers: { 'content-length': String(MAX_BODY_BYTES + 1) }
      })
    )

    expect((await refusal(() => feed.fetch(FEED_URL))).message).toBe(
      'Calendar feed response body exceeds maximum size'
    )
  })

  it('refuses a streamed body that grows past the cap', async () => {
    // No `Content-Length`, so the only defence is counting the bytes as they arrive.
    const { feed } = gateway(new Response('x'.repeat(MAX_BODY_BYTES + 1), { status: 200 }))

    expect((await refusal(() => feed.fetch(FEED_URL))).message).toBe(
      'Calendar feed response body exceeds maximum size'
    )
  })

  it('accepts a body of exactly the cap', async () => {
    const body = 'x'.repeat(MAX_BODY_BYTES)
    const { feed } = gateway(new Response(body, { status: 200 }))

    await expect(feed.fetch(FEED_URL)).resolves.toHaveLength(MAX_BODY_BYTES)
  })

  it('answers an empty body for a response without one, as a 204 has', async () => {
    const { feed } = gateway(new Response(null, { status: 204 }))

    await expect(feed.fetch(FEED_URL)).resolves.toBe('')
  })

  it('reports a network rejection as a fetch failure', async () => {
    const { feed } = gateway(Promise.reject(new TypeError('fetch failed')))

    const error = await refusal(() => feed.fetch(FEED_URL))

    expect(error).toBeInstanceOf(CalendarFeedFetchError)
    expect(error.message).toBe('Failed to fetch calendar feed')
  })

  it('gives the connection five seconds', async () => {
    vi.useFakeTimers()
    const { feed } = gateway(new Promise<Response>(() => undefined))

    const pending = refusal(() => feed.fetch(FEED_URL))
    await vi.advanceTimersByTimeAsync(CONNECT_TIMEOUT_MS)

    expect((await pending).code).toBe('CALENDAR_FEED_FETCH')
  })

  it('gives the body ten seconds', async () => {
    vi.useFakeTimers()
    const body = new ReadableStream<Uint8Array>({
      start() {
        // Headers arrived; the body never does.
      }
    })
    const { feed } = gateway(new Response(body, { status: 200 }))

    const pending = refusal(() => feed.fetch(FEED_URL))
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS)

    expect((await pending).code).toBe('CALENDAR_FEED_FETCH')
  })

  it('stops the clock once the body has arrived', async () => {
    vi.useFakeTimers()
    const { feed, calls } = gateway(new Response('BEGIN:VCALENDAR', { status: 200 }))

    await expect(feed.fetch(FEED_URL)).resolves.toBe('BEGIN:VCALENDAR')
    // No timer is left to abort a connection nobody is reading: advancing time changes nothing.
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS * 2)

    expect(calls[0]?.signal.aborted).toBe(false)
  })
})
