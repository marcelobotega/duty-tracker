import Decimal from 'decimal.js'
import type { RateCategory } from '../../../contract/compensation-rate'
import type { Earnings, IncidentEarningLine, StandbyEarningLine } from '../../../contract/earnings'
import type { IncidentRow } from '../incident'
import type { ProfileRow } from '../profile'
import { formatApiTimestamp } from '../../domain/api-timestamp'
import {
  CompensationRateNotFoundError,
  OnCallPeriodNotFoundError,
  ProfileNotFoundError
} from '../../domain/errors'
import { formatLocalDate } from '../../domain/local-date'
import {
  HOURS_SCALE,
  MONEY_SCALE,
  formatDecimal,
  fromStoredDecimal,
  roundMoney
} from '../../domain/money'
import type { OvertimeEntry } from '../../domain/overtime'
import {
  buildOvertimeContext,
  incidentsWithOvertime,
  type CalculationRateReader
} from '../incident/calculate'
import { standbyEntriesFor, type CalculationProfileReader } from './day-entries'
import type { HolidayRow, PeriodFinder, PeriodId, PeriodRow } from '../on-call-period'

/**
 * `calculateEarnings` (#494): the money view of a period. Standby hours are priced with the
 * profile's hourly rate, the 160-hour standard month and the day's standby percentage; every
 * incident contributes its overtime's base and allowance lines; the grand total is the two sums added
 * and rounded once at scale 2.
 *
 * The incident half is the overtime calculation in `domain/overtime.ts`. An incident wholly inside
 * working hours earns nothing and is *absent* from `incidentLines`, because the calculation refuses
 * it, not because it is priced at zero.
 */

/** A standard month is 160 hours' pay, whatever its length. */
export const STANDARD_MONTHLY_HOURS = 160

/** The two MyHR option labels, verbatim — the en dash is the seed's and the fixture's. */
const COMPENSATION_LABELS = {
  WEEKDAY_SATURDAY: 'On-call Monday–Saturday',
  SUNDAY_HOLIDAY: 'On-call Sunday / Holiday'
} as const

/** The incidents of one period; `store.incidents` satisfies it. */
export interface CalculationIncidentReader {
  findByPeriodId(periodId: number): readonly IncidentRow[]
}

/**
 * The period, then its standby lines, then its incident lines, then the total. The lookups follow
 * operation order, so a store missing both a period and a profile answers the
 * period, and one missing the profile answers before the rate table is read.
 */
export function calculateEarnings(
  periods: PeriodFinder,
  holidays: { findByPeriodId(periodId: number): readonly HolidayRow[] },
  profiles: CalculationProfileReader,
  incidents: CalculationIncidentReader,
  rates: CalculationRateReader
) {
  return (input: PeriodId): Earnings => {
    const period = periods.findById(input.id)

    if (period === undefined) {
      throw new OnCallPeriodNotFoundError(input.id)
    }

    const profile = profiles.find()

    if (profile === undefined) {
      throw new ProfileNotFoundError()
    }

    // The base rate is read before anything is calculated, so a table without one refuses
    // even a period that has no incidents and would not have used it.
    const overtimeBasePercentage = firstRatePercentage(rates, 'OVERTIME_BASE')
    const holidayRows = holidays.findByPeriodId(period.id)
    const standbyLines = standbyEarnings(period, profile, holidayRows)
    const standbyTotal = sum(standbyLines.map((line) => fromStoredDecimal(line.amount)))
    const incidentResult = incidentEarnings(
      incidents.findByPeriodId(period.id),
      profile,
      overtimeBasePercentage,
      holidayRows,
      rates
    )

    return {
      periodId: period.id,
      periodStart: formatApiTimestamp(period.startDateTime),
      periodEnd: formatApiTimestamp(period.endDateTime),
      standbyLines,
      incidentLines: incidentResult.lines,
      grandTotal: formatMoney(standbyTotal.plus(incidentResult.total))
    }
  }
}

/**
 * `StandbyEarningLineResponse` per day: hours × rate × 160 × percentage ÷ 100, rounded once at scale
 * 2. The hours are the day entry's, at scale 4, and the line keeps them so a screen does not have to
 * re-derive them.
 */
function standbyEarnings(
  period: PeriodRow,
  profile: ProfileRow,
  holidays: readonly HolidayRow[]
): StandbyEarningLine[] {
  const hourlyRate = fromStoredDecimal(profile.hourlyRate)
  const percentages = {
    WEEKDAY_SATURDAY: fromStoredDecimal(profile.standbyWeekdaySaturdayPct),
    SUNDAY_HOLIDAY: fromStoredDecimal(profile.standbySundayHolidayPct)
  }

  return standbyEntriesFor(period, profile, holidays).map((entry) => ({
    date: formatLocalDate(entry.date),
    dayLabel: entry.dayLabel,
    compensationLabel: COMPENSATION_LABELS[entry.rateType],
    hours: formatDecimal(entry.hours, HOURS_SCALE),
    amount: formatMoney(
      entry.hours
        .times(hourlyRate)
        .times(STANDARD_MONTHLY_HOURS)
        .times(percentages[entry.rateType])
        .dividedBy(100)
    ),
    capped: entry.capped
  }))
}

interface IncidentEarnings {
  readonly lines: IncidentEarningLine[]
  readonly total: Decimal
}

/**
 * The incident loop builds context once from the profile, period holidays and
 * allowance table, so the per-incident work is arithmetic only; an incident inside working hours is
 * skipped, and every other failure is the caller's to see.
 */
function incidentEarnings(
  incidentRows: readonly IncidentRow[],
  profile: ProfileRow,
  overtimeBasePercentage: Decimal,
  holidayRows: readonly HolidayRow[],
  rates: CalculationRateReader
): IncidentEarnings {
  if (incidentRows.length === 0) {
    return { lines: [], total: new Decimal(0) }
  }

  const context = buildOvertimeContext(profile, holidayRows, rates)
  const hourlyRate = fromStoredDecimal(profile.hourlyRate)
  const lines: IncidentEarningLine[] = []
  let total = new Decimal(0)

  for (const { incident, entries } of incidentsWithOvertime(incidentRows, context)) {
    const subtotal = incidentSubtotal(entries, hourlyRate, overtimeBasePercentage)

    lines.push({
      incidentId: incident.id,
      incidentName: incident.name,
      hoursSummary: hoursSummary(entries),
      subtotal: formatMoney(subtotal)
    })
    total = total.plus(subtotal)
  }

  return { lines, total }
}

/**
 * `calculateIncidentSubtotal`: every entry priced at its own percentage, each division rounded at
 * scale 2 before the additions, and the sum rounded at scale 2 again.
 */
function incidentSubtotal(
  entries: readonly OvertimeEntry[],
  hourlyRate: Decimal,
  overtimeBasePercentage: Decimal
): Decimal {
  let total = new Decimal(0)

  for (const entry of entries) {
    const amount = entry.isAllowanceEntry
      ? entry.allowanceHours!.times(hourlyRate).times(entry.allowancePercentage!).dividedBy(100)
      : entry.overtimeHours!.times(hourlyRate).times(overtimeBasePercentage).dividedBy(100)

    total = total.plus(roundMoney(amount))
  }

  return roundMoney(total)
}

/**
 * `buildHoursSummary`: the claimed base hours as one figure, then one figure per percentage, highest
 * percentage first, joined with ` + `. The example app documented is `3h overtime + 2h 50%
 * allowance + 1h 35% allowance`.
 *
 * Percentages group by numeric value, not by spelling: `50.0000` and `50.0` belong to one group.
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

/** Returns the category's one rate, refusing when none or multiple rates are found. */
function firstRatePercentage(rates: CalculationRateReader, category: RateCategory): Decimal {
  const found = rates.findByCategory(category)

  if (found.length === 0) {
    throw new CompensationRateNotFoundError(`No compensation rate found for: ${category}`)
  }

  if (found.length > 1) {
    throw new Error(
      `Ambiguous compensation rate: expected exactly one rate for ${category} but found ${found.length}`
    )
  }

  return fromStoredDecimal(found[0]!.percentage)
}

/** Rounds money to scale 2 using half-up rounding, in the text the fixtures compare. */
function formatMoney(value: Decimal): string {
  return formatDecimal(roundMoney(value), MONEY_SCALE)
}

/** `stripTrailingZeros().toPlainString()`: `2.0000` is `'2'`, `2.5000` is `'2.5'`, `50.0000` is `'50'`. */
function plain(value: Decimal): string {
  return value.toFixed()
}

function sum(values: readonly Decimal[]): Decimal {
  return values.reduce((total, value) => total.plus(value), new Decimal(0))
}
