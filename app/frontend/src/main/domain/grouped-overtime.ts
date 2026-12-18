import Decimal from 'decimal.js'
import { formatLocalDate, type LocalDate } from './local-date'
import type { OvertimeEntry } from './overtime'

/**
 * `groupOvertimeLines` combines overtime segments from the calculation into report lines.
 *
 * The MyHR sheet wants one row per *option*: the base line of a date, and one allowance line per
 * percentage. So segments are grouped by three things — the date, whether the line is an allowance
 * line, and the allowance percentage (`null` on the base line) — and the group's hours are summed.
 * Groups retain first-seen order: each date's base line comes before its allowance lines, followed
 * by the next date.
 *
 * Two rules hide in that sum:
 *
 * - **Sum the claimed hours, never re-round them.** Each segment was already rounded up to whole
 *   hours on its own by the overtime calculation; two one-hour segments are two hours. Re-deriving
 *   the hours from the times would shrink them; grouped hours are additive.
 * - **An incident is named once per line.** A 21:00–23:00 incident contributes two segments to one
 *   slot, and the line still lists its id once.
 */

/** One segment of one incident: the incident is what the grouped line names, the entry what it sums. */
export interface ReportOvertimeSegment {
  readonly incidentId: number
  readonly entry: OvertimeEntry
}

/**
 * One grouped line: the accumulator while the segments are walked, and the answer afterwards. The
 * decimals stay exact; the response mapper does the formatting.
 */
export interface GroupedOvertimeLine {
  readonly date: LocalDate
  readonly isAllowanceEntry: boolean
  readonly allowancePercentage: Decimal | null
  hours: Decimal
  incidentIds: number[]
}

/**
 * Groups use the percentage's numeric value as part of the key. Every allowance percentage comes
 * from a four-place stored value, so equivalent decimal values have the same scale. The hours summary
 * uses the same value-based grouping.
 */
export function groupOvertimeLines(
  segments: readonly ReportOvertimeSegment[]
): GroupedOvertimeLine[] {
  const groups = new Map<string, GroupedOvertimeLine>()

  for (const segment of segments) {
    const entry = segment.entry
    const key = groupKey(entry)
    let group = groups.get(key)

    if (group === undefined) {
      group = {
        date: entry.date,
        isAllowanceEntry: entry.isAllowanceEntry,
        allowancePercentage: entry.allowancePercentage,
        hours: new Decimal(0),
        incidentIds: []
      }
      groups.set(key, group)
    }

    group.hours = group.hours.plus(claimedHours(entry))

    if (!group.incidentIds.includes(segment.incidentId)) {
      group.incidentIds.push(segment.incidentId)
    }
  }

  return [...groups.values()]
}

function groupKey(entry: OvertimeEntry): string {
  const percentage = entry.allowancePercentage === null ? '' : entry.allowancePercentage.toString()

  return `${formatLocalDate(entry.date)}|${entry.isAllowanceEntry}|${percentage}`
}

/**
 * The hours the line claims: the base hours on a base line, the allowance hours on the allowance
 * line it prices. The calculation writes exactly one of the two, which is the invariant the entry
 * type expresses through `isAllowanceEntry`.
 */
function claimedHours(entry: OvertimeEntry): Decimal {
  const hours = entry.isAllowanceEntry ? entry.allowanceHours : entry.overtimeHours

  if (hours === null) {
    throw new Error(
      `Overtime entry for ${formatLocalDate(entry.date)} has no ${entry.isAllowanceEntry ? 'allowance' : 'overtime'} hours`
    )
  }

  return hours
}
