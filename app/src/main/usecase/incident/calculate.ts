import Decimal from 'decimal.js'
import type { RateCategory } from '../../../contract/compensation-rate'
import type { OvertimeEntries } from '../../../contract/overtime'
import {
  IncidentNotFoundError,
  IncidentDuringWorkingHoursError,
  ProfileNotFoundError
} from '../../domain/errors'
import { requirePositiveIncidentId } from '../../domain/incident'
import { formatLocalDate } from '../../domain/local-date'
import { parseLocalDateTime } from '../../domain/local-date-time'
import { formatLocalTime, parseLocalTime } from '../../domain/local-time'
import { HOURS_SCALE, RATE_PERCENTAGE_SCALE, formatDecimal } from '../../domain/money'
import {
  calculateOvertimeEntries,
  type AllowanceRateSlot,
  type OvertimeContext,
  type OvertimeEntry
} from '../../domain/overtime'
import { parseWorkingDays } from '../../domain/working-days'
import type { RateRow } from '../compensation-rate'
import type { HolidayRow, PeriodHolidayReader } from '../on-call-period'
import type { ProfileRow } from '../profile'
import type { IncidentFinder, IncidentId, IncidentRow } from '../incident'

/**
 * `calculateIncidentOvertime` (#495): an incident's overtime segments, priced
 * by the allowance table. The rules live in `domain/overtime.ts`; this module is the reads, the two
 * refusals and the response mapping.
 *
 * The profile is required, as in every period calculation: without one the operation refuses
 * `PROFILE_MISSING` rather than pricing against an invented default week.
 */

/**
 * The stored profile, or the one refusal every period calculation answers with. Stated here so
 * day entries, earnings, the report and this operation cannot drift into different rules.
 */
export function requireProfile(profiles: { find(): ProfileRow | undefined }): ProfileRow {
  const profile = profiles.find()

  if (profile === undefined) {
    throw new ProfileNotFoundError('EngineerProfile not found')
  }

  return profile
}

/** The one profile row the calculation reads; `store.profile` satisfies it. */
export interface OvertimeProfileReader {
  find(): ProfileRow | undefined
}

/** The compensation-rate table's category lookup; `store.rates` satisfies it. */
export interface CalculationRateReader {
  findByCategory(category: RateCategory): readonly RateRow[]
}

/**
 * The period-constant inputs — the profile's window and
 * working days, the period's holiday dates and the allowance table — read once so a batch caller can
 * calculate every incident of the period without repeating a query per incident.
 */
export function loadOvertimeContext(
  profile: ProfileRow,
  periodId: number,
  holidays: PeriodHolidayReader,
  rates: CalculationRateReader
): OvertimeContext {
  return buildOvertimeContext(profile, holidays.findByPeriodId(periodId), rates)
}

/**
 * Builds the same context from
 * holiday rows the caller already read, which is earnings' case — it reads them once for the standby
 * lines and hands the same rows over, rather than asking the store for them twice.
 *
 * The allowance table is read whole and narrowed to the incident's day type in the domain. It is one
 * query either way, and it is the same query {@link loadOvertimeContext} makes for a batch.
 */
export function buildOvertimeContext(
  profile: ProfileRow,
  holidayRows: readonly HolidayRow[],
  rates: CalculationRateReader
): OvertimeContext {
  const allowanceRates: AllowanceRateSlot[] = rates
    .findByCategory('OVERTIME_ALLOWANCE')
    .map((rate) => ({
      overtimeDayType: rate.overtimeDayType,
      timeFrom: rate.timeFrom,
      timeTo: rate.timeTo,
      percentage: rate.percentage
    }))

  return {
    workStart: parseLocalTime(profile.workStartTime),
    workEnd: parseLocalTime(profile.workEndTime),
    workingDays: parseWorkingDays(profile.workingDays),
    holidayDates: new Set(holidayRows.map((holiday) => holiday.date)),
    allowanceRates
  }
}

/**
 * Calculates one incident against a context already loaded for its
 * period. The domain refuses an incident wholly inside working hours, and that refusal is the
 * caller's to handle — earnings and the report skip it, the standalone operation answers with it.
 */
export function overtimeEntriesFor(
  incident: IncidentRow,
  context: OvertimeContext
): OvertimeEntry[] {
  return calculateOvertimeEntries(
    {
      start: parseLocalDateTime(incident.startDateTime),
      end: parseLocalDateTime(incident.endDateTime)
    },
    context
  )
}

/** One incident and the overtime segments it contributes, in the order the calculation emitted them. */
export interface IncidentOvertime {
  readonly incident: IncidentRow
  readonly entries: readonly OvertimeEntry[]
}

/**
 * The per-incident loop two use cases share — earnings and the report both walk a period's incidents
 * and drop the one that falls wholly inside working hours. The skip belongs with the calculation
 * that refuses it, so neither caller restates the catch; the incident itself is kept in the pair
 * because each caller still needs its id and name.
 */
export function incidentsWithOvertime(
  incidentRows: readonly IncidentRow[],
  context: OvertimeContext
): IncidentOvertime[] {
  const calculated: IncidentOvertime[] = []

  for (const incident of incidentRows) {
    try {
      calculated.push({ incident, entries: overtimeEntriesFor(incident, context) })
    } catch (error) {
      if (error instanceof IncidentDuringWorkingHoursError) {
        continue
      }

      throw error
    }
  }

  return calculated
}

/**
 * `OvertimeEntriesResponse`, field for field. Hours leave at scale 4 and the allowance percentage at
 * the rate column's scale, which is what the fixtures compare: `'2.0000'`, `'50.0000'`.
 */
export function toOvertimeEntriesResponse(
  incidentId: number,
  entries: readonly OvertimeEntry[]
): OvertimeEntries {
  return {
    incidentId,
    hoursSummary: hoursSummary(entries),
    entries: entries.map((entry) => ({
      incidentId,
      overtimeHours: entry.overtimeHours === null ? null : formatDecimal(entry.overtimeHours, HOURS_SCALE),
      allowanceHours:
        entry.allowanceHours === null ? null : formatDecimal(entry.allowanceHours, HOURS_SCALE),
      allowancePercentage:
        entry.allowancePercentage === null
          ? null
          : formatDecimal(entry.allowancePercentage, RATE_PERCENTAGE_SCALE),
      date: formatLocalDate(entry.date),
      timeFrom: formatLocalTime(entry.timeFrom, { withSeconds: true }),
      timeTo: formatLocalTime(entry.timeTo, { withSeconds: true }),
      isAllowanceEntry: entry.isAllowanceEntry
    }))
  }
}

/**
 * `buildHoursSummary`: the claimed base hours as one figure, then one figure per percentage, highest
 * percentage first, joined with ` + `. The example app documented is `3h overtime + 2h 50% allowance
 * + 1h 35% allowance`.
 *
 * Percentages group by numeric value, not by spelling: `50.0000` and `50.0` belong to one group.
 * This is the one place the sentence is built — earnings incident lines and the standalone
 * `incidents:calculate` answer both carry it, so no caller re-derives it.
 */
export function hoursSummary(entries: readonly OvertimeEntry[]): string {
  let overtimeHours = new Decimal(0)
  const allowanceByPercentage = new Map<string, { percentage: Decimal; hours: Decimal }>()

  for (const entry of entries) {
    if (!entry.isAllowanceEntry) {
      overtimeHours = overtimeHours.plus(entry.overtimeHours!)
      continue
    }

    const percentage = entry.allowancePercentage!
    const key = percentage.toString()
    const group = allowanceByPercentage.get(key)

    if (group === undefined) {
      allowanceByPercentage.set(key, { percentage, hours: entry.allowanceHours! })
    } else {
      group.hours = group.hours.plus(entry.allowanceHours!)
    }
  }

  const parts: string[] = []

  if (overtimeHours.greaterThan(0)) {
    parts.push(`${plain(overtimeHours)}h overtime`)
  }

  const highestFirst = [...allowanceByPercentage.values()].sort((left, right) =>
    right.percentage.comparedTo(left.percentage)
  )

  for (const group of highestFirst) {
    parts.push(`${plain(group.hours)}h ${plain(group.percentage)}% allowance`)
  }

  return parts.join(' + ')
}

/** `stripTrailingZeros().toPlainString()`: `2.0000` is `'2'`, `2.5000` is `'2.5'`, `50.0000` is `'50'`. */
function plain(value: Decimal): string {
  return value.toFixed()
}

/**
 * The operation checks for a positive id before looking for the row, returns `INCIDENT_MISSING` when
 * it is absent, and then reads the
 * period-constant inputs are read for the incident's own period.
 */
export function calculateIncidentOvertime(
  incidents: IncidentFinder,
  profiles: OvertimeProfileReader,
  holidays: PeriodHolidayReader,
  rates: CalculationRateReader
) {
  return (input: IncidentId): OvertimeEntries => {
    requirePositiveIncidentId(input.id)

    const incident = incidents.findById(input.id)

    if (incident === undefined) {
      throw new IncidentNotFoundError(input.id)
    }

    const context = loadOvertimeContext(requireProfile(profiles), incident.onCallPeriodId, holidays, rates)

    return toOvertimeEntriesResponse(incident.id, overtimeEntriesFor(incident, context))
  }
}
