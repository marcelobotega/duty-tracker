import type { OnCallDayEntries, OnCallDayEntry } from '../../../contract/earnings'
import { OnCallPeriodNotFoundError, ProfileNotFoundError } from '../../domain/errors'
import { formatLocalDate } from '../../domain/local-date'
import { parseLocalDateTime } from '../../domain/local-date-time'
import { parseLocalTime } from '../../domain/local-time'
import { HOURS_SCALE, formatDecimal } from '../../domain/money'
import { standbyDayEntries, type StandbyDayEntry } from '../../domain/standby-hours'
import { parseWorkingDays } from '../../domain/working-days'
import type { ProfileRow } from '../profile'
import type { HolidayRow, PeriodFinder, PeriodId, PeriodRow } from '../on-call-period'

/**
 * `calculateDayEntries` (#494): the day entries of one period, and the money view's
 * shared first half. The rules live in `domain/standby-hours.ts`; this module reads the three rows
 * they need and formats the result.
 *
 * The profile is required. Incident overtime has default work hours when no profile exists, but this
 * calculation and earnings both refuse the missing profile.
 */

/** The one profile row the calculations read; `store.profile` satisfies it. */
export interface CalculationProfileReader {
  find(): ProfileRow | undefined
}

/**
 * The day entries as the domain's values, which is what the earnings calculation prices. The
 * holiday rows are already in date order; only their dates matter here.
 */
export function standbyEntriesFor(
  period: PeriodRow,
  profile: ProfileRow,
  holidays: readonly HolidayRow[]
): StandbyDayEntry[] {
  return standbyDayEntries(
    {
      start: parseLocalDateTime(period.startDateTime),
      end: parseLocalDateTime(period.endDateTime)
    },
    parseWorkingDays(profile.workingDays),
    new Set(holidays.map((holiday) => holiday.date)),
    {
      start: parseLocalTime(profile.workStartTime),
      end: parseLocalTime(profile.workEndTime)
    }
  )
}

/**
 * `OnCallDayEntryResponse`, field for field. The hours leave at scale 4, which is the scale the
 * fixtures compare — `'15.0000'`, never `'15'`.
 */
export function toDayEntryResponse(entry: StandbyDayEntry): OnCallDayEntry {
  return {
    date: formatLocalDate(entry.date),
    dayLabel: entry.dayLabel,
    hours: formatDecimal(entry.hours, HOURS_SCALE),
    rateType: entry.rateType,
    capped: entry.capped
  }
}

/** Returns the period's entries, or a refusal naming what is missing. */
export function calculateDayEntries(
  periods: PeriodFinder,
  holidays: { findByPeriodId(periodId: number): readonly HolidayRow[] },
  profiles: CalculationProfileReader
) {
  return (input: PeriodId): OnCallDayEntries => {
    const period = periods.findById(input.id)

    if (period === undefined) {
      throw new OnCallPeriodNotFoundError(input.id)
    }

    const profile = profiles.find()

    if (profile === undefined) {
      throw new ProfileNotFoundError('EngineerProfile not found')
    }

    return {
      periodId: period.id,
      entries: standbyEntriesFor(period, profile, holidays.findByPeriodId(period.id)).map(
        toDayEntryResponse
      )
    }
  }
}
