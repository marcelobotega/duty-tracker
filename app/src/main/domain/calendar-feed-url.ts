import { InvalidCalendarFeedUrlError } from './errors'

/**
 * Validates calendar feed URLs: only HTTPS URLs on the incident.io feed host are accepted, and
 * private or local addresses are refused. Each refusal carries the field name for the profile form.
 *
 * Whitespace is rejected before parsing, and the authority form (`https://`) is required explicitly.
 */

/** Maximum accepted URL length. */
export const MAX_CALENDAR_FEED_URL_LENGTH = 2048

/** The only host accepted for a calendar feed. */
export const ALLOWED_CALENDAR_FEED_HOST = 'app.incident.io'

/** The field a profile form has to point at, which is the one input this rule reads. */
const FIELD = 'calendarFeedUrl'

/** Validates the supplied URL without trimming it. */
export function validateCalendarFeedUrl(url: string): void {
  if (url.trim() === '') {
    refuse('Calendar feed URL is not configured')
  }

  if (url.length > MAX_CALENDAR_FEED_URL_LENGTH) {
    refuse(`Calendar feed URL must not exceed ${MAX_CALENDAR_FEED_URL_LENGTH} characters`)
  }

  if (/\s/.test(url)) {
    refuse('Calendar feed URL is not a valid URL')
  }

  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(url)?.[1]

  if (scheme?.toLowerCase() !== 'https') {
    refuse('Calendar feed URL must use HTTPS')
  }

  // Require an explicit authority; otherwise URL parsing may treat the address as opaque.
  if (!/^https:\/\//i.test(url)) {
    refuse('Calendar feed URL is not a valid URL')
  }

  let parsed: URL

  try {
    parsed = new URL(url)
  } catch {
    refuse('Calendar feed URL is not a valid URL')
  }

  const host = stripBrackets(parsed.hostname)

  if (host === '') {
    refuse('Calendar feed URL is not a valid URL')
  }

  if (isPrivateOrLocalhost(host)) {
    refuse('Calendar feed URL host is not allowed')
  }

  if (host.toLowerCase() !== ALLOWED_CALENDAR_FEED_HOST) {
    refuse(`Calendar feed URL host must be ${ALLOWED_CALENDAR_FEED_HOST}`)
  }
}

/** Removes the brackets used around an IPv6 literal in a URL hostname. */
function stripBrackets(host: string): string {
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host
}

/** Identifies localhost and private IPv4/IPv6 addresses. */
function isPrivateOrLocalhost(host: string): boolean {
  const lower = host.toLowerCase()

  if (lower === 'localhost') {
    return true
  }

  if (/^(127\.|0\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(lower)) {
    return true
  }

  if (lower === '::1' || lower === '0:0:0:0:0:0:0:1') {
    return true
  }

  return /^(fc|fd)[0-9a-f]{2}:/.test(lower) || lower.startsWith('fe80:')
}

function refuse(message: string): never {
  throw new InvalidCalendarFeedUrlError(message, FIELD)
}
