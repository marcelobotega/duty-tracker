/**
 * A time-of-day value, as the `'HH:MM:SS'` text a column holds and nothing else.
 *
 * Wall-clock time of day: no offset, no zone, no instant. A time is what the stored string says, so
 * parsing it can never shift it by an hour across a daylight-saving boundary. `fraction` keeps any
 * digits after the second exactly as written, up to nanosecond precision.
 */
export interface LocalTime {
  readonly hour: number
  readonly minute: number
  readonly second: number
  /** Digits after the decimal point of the second, exactly as stored: `''` or `'527185'`. */
  readonly fraction: string
}

/** A fraction has at most nine digits, the precision represented by this value object. */
const NANOSECOND_DIGITS = 9

/** Builds a time of day, rejecting `24:00` and `09:60` rather than normalising them. */
export function localTime(
  hour: number,
  minute: number,
  second = 0,
  fraction = ''
): LocalTime {
  requireInteger(hour, 0, 23, 'hour')
  requireInteger(minute, 0, 59, 'minute')
  requireInteger(second, 0, 59, 'second')

  if (!/^\d{1,9}$/.test(fraction) && fraction !== '') {
    throw new RangeError(`fraction must be 1 to 9 digits: ${JSON.stringify(fraction)}`)
  }

  return { hour, minute, second, fraction }
}

/** Parses `'HH:MM'`, `'HH:MM:SS'`, or `'HH:MM:SS.fffffffff'`. */
export function parseLocalTime(text: string): LocalTime {
  const match = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?$/.exec(text)

  if (match === null) {
    throw new RangeError(`not an ISO local time: ${JSON.stringify(text)}`)
  }

  return localTime(Number(match[1]), Number(match[2]), Number(match[3] ?? 0), match[4] ?? '')
}

/**
 * Formats as `'HH:MM'` when there are no seconds, or `'HH:MM:SS.fff'` when there are.
 * `withSeconds` always writes seconds, which is the form the time columns store.
 */
export function formatLocalTime(time: LocalTime, options: { withSeconds?: boolean } = {}): string {
  const base = `${pad(time.hour)}:${pad(time.minute)}`

  if (!options.withSeconds && time.second === 0 && time.fraction === '') {
    return base
  }

  const fraction = time.fraction === '' ? '' : '.' + time.fraction
  return `${base}:${pad(time.second)}${fraction}`
}

/** The minute of the day, ignoring seconds. */
export function minutesOfDay(time: LocalTime): number {
  return time.hour * 60 + time.minute
}

/**
 * Converts to decimal hours using the same `hour + minute / 60.0` expression as the standby-hours
 * calculation. Seconds are ignored.
 */
export function hoursAsDouble(time: LocalTime): number {
  return time.hour + time.minute / 60.0
}

/**
 * Compares times by their components. Fractions compare at nanosecond precision, so `.5`, `.50` and
 * `.500000000` are one value. The digits are kept as written for formatting, so they are padded here
 * instead of normalised.
 */
export function compareLocalTimes(left: LocalTime, right: LocalTime): number {
  return (
    left.hour - right.hour ||
    left.minute - right.minute ||
    left.second - right.second ||
    compareFractions(left.fraction, right.fraction)
  )
}

function compareFractions(left: string, right: string): number {
  const paddedLeft = left.padEnd(NANOSECOND_DIGITS, '0')
  const paddedRight = right.padEnd(NANOSECOND_DIGITS, '0')

  if (paddedLeft < paddedRight) {
    return -1
  }
  if (paddedLeft > paddedRight) {
    return 1
  }
  return 0
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function requireInteger(value: number, minimum: number, maximum: number, name: string): void {
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new RangeError(`${name} must be an integer between ${minimum} and ${maximum}: ${value}`)
  }
}
