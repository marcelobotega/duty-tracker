import { formatLocalDate } from './local-date'
import { parseLocalDateTime, type LocalDateTime } from './local-date-time'
import { formatLocalTime } from './local-time'

/**
 * The wire text for a local date-time: `'2025-12-15T14:00:00'`, seconds
 * always written, and a fraction only when the stored value had one.
 *
 * The store keeps the same value to the minute (`clock.ts`), so this is the one place the two forms
 * meet: every operation that echoes a timestamp formats it here, and no repository or schema has to
 * know that the wire carries seconds the database does not.
 */
export function formatApiTimestamp(stored: string): string {
  return formatApiTimestampOf(parseLocalDateTime(stored))
}

/**
 * The same text for a value that was never stored. The calendar preview is the one caller (#497):
 * its events come from an ICS document at second precision, and nothing keeps them to a minute.
 */
export function formatApiTimestampOf(value: LocalDateTime): string {
  const time = formatLocalTime(value.time, { withSeconds: true })

  return `${formatLocalDate(value.date)}T${time}`
}
