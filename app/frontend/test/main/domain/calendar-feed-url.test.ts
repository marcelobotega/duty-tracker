import { describe, expect, it } from 'vitest'
import { AppError } from '../../../src/contract/result'
import { validateCalendarFeedUrl } from '../../../src/main/domain/calendar-feed-url'

interface Refusal {
  readonly url: string
  readonly message: string
}

/**
 * The refusals, message for message: a golden fixture quotes the exact text, so a reworded one fails
 * the suite.
 */
const REFUSALS: readonly Refusal[] = [
  { url: '   ', message: 'Calendar feed URL is not configured' },
  { url: 'app.incident.io/feed.ics', message: 'Calendar feed URL must use HTTPS' },
  { url: 'ftp://app.incident.io/feed.ics', message: 'Calendar feed URL must use HTTPS' },
  { url: 'http://app.incident.io/feed.ics', message: 'Calendar feed URL must use HTTPS' },
  { url: 'https://app.incident.io/feed .ics', message: 'Calendar feed URL is not a valid URL' },
  { url: 'https:app.incident.io/feed.ics', message: 'Calendar feed URL is not a valid URL' },
  { url: 'https:/app.incident.io/feed.ics', message: 'Calendar feed URL is not a valid URL' },
  { url: 'https://', message: 'Calendar feed URL is not a valid URL' },
  { url: 'https://localhost/feed.ics', message: 'Calendar feed URL host is not allowed' },
  { url: 'https://127.0.0.1/feed.ics', message: 'Calendar feed URL host is not allowed' },
  { url: 'https://10.1.2.3/feed.ics', message: 'Calendar feed URL host is not allowed' },
  { url: 'https://192.168.0.5/feed.ics', message: 'Calendar feed URL host is not allowed' },
  { url: 'https://172.16.0.1/feed.ics', message: 'Calendar feed URL host is not allowed' },
  { url: 'https://172.31.255.255/feed.ics', message: 'Calendar feed URL host is not allowed' },
  { url: 'https://169.254.169.254/feed.ics', message: 'Calendar feed URL host is not allowed' },
  { url: 'https://[::1]/feed.ics', message: 'Calendar feed URL host is not allowed' },
  { url: 'https://[fd00::1]/feed.ics', message: 'Calendar feed URL host is not allowed' },
  {
    url: 'https://calendar.google.com/feed.ics',
    message: 'Calendar feed URL host must be app.incident.io'
  },
  {
    url: `https://app.incident.io/${'a'.repeat(2048)}`,
    message: 'Calendar feed URL must not exceed 2048 characters'
  }
]

/** The failure the rule raised, so a test can read its code and details instead of only its exit. */
function refusal(url: string): AppError {
  try {
    validateCalendarFeedUrl(url)
  } catch (error) {
    if (error instanceof AppError) {
      return error
    }

    throw error
  }

  throw new Error(`${url} was accepted, but the validator refused it`)
}

describe('the calendar feed URL rule', () => {
  it.each(REFUSALS)('refuses a feed URL with the expected message', ({ url, message }) => {
    const error = refusal(url)

    expect(error.code).toBe('INVALID_CALENDAR_FEED_URL')
    expect(error.message).toBe(message)
    // The field a form points at, which the app problem detail could not say.
    expect(error.details).toEqual([{ field: 'calendarFeedUrl', message }])
  })

  it('accepts incident.io feed URLs with a mixed-case host and alternate HTTPS origin', () => {
    expect(() => validateCalendarFeedUrl('https://app.incident.io/feed/abc.ics')).not.toThrow()
    expect(() => validateCalendarFeedUrl('https://APP.Incident.io:8443/feed/abc.ics')).not.toThrow()
  })

  it('refuses a URL without the // authority form, which app saw as a URI with no host', () => {
    // `new URL` repairs `https:app.incident.io/feed.ics` into a host the rule would accept; the
    // missing authority is what makes app answer 'not a valid URL'.
    expect(refusal('https:app.incident.io/feed.ics').message).toBe(
      'Calendar feed URL is not a valid URL'
    )
  })

  it('refuses a public 172.x host as the wrong host, not as a private address', () => {
    // 172.32 is outside the private 172.16/12 range; only the allowed-host rule can refuse it.
    expect(refusal('https://172.32.0.1/feed.ics').message).toBe(
      'Calendar feed URL host must be app.incident.io'
    )
  })
})
