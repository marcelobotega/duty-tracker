import type { OnCallPeriodReport } from '../../../contract/report'
import { formatApiTimestamp } from '../../domain/api-timestamp'
import { OnCallPeriodNotFoundError, ProfileNotFoundError } from '../../domain/errors'
import { groupOvertimeLines, type ReportOvertimeSegment } from '../../domain/grouped-overtime'
import { formatLocalDate } from '../../domain/local-date'
import { HOURS_SCALE, RATE_PERCENTAGE_SCALE, formatDecimal } from '../../domain/money'
import {
  buildOvertimeContext,
  incidentsWithOvertime,
  type CalculationRateReader
} from '../incident/calculate'
import { standbyEntriesFor, toDayEntryResponse, type CalculationProfileReader } from './day-entries'
import type { CalculationIncidentReader } from './earnings'
import {
  toHolidayResponse,
  type PeriodFinder,
  type PeriodHolidayReader,
  type PeriodId
} from '../on-call-period'

/**
 * `generatePeriodReport` (#496): the MyHR report for one period. It is the day entries
 * (#494) and the overtime calculation (#495) in one body, with the overtime segments grouped the way
 * grouped by `groupOvertimeLines` (`domain/grouped-overtime.ts`).
 *
 * The report is read-only and composes the two calculations rather than restating them: the standby
 * lines are `standbyEntriesFor`, the overtime comes from `overtimeEntriesFor` against one context
 * loaded for the period. Two behaviours a reader has to know:
 *
 * - **A missing profile is `PROFILE_MISSING`, before any incident is read.** The day-entry
 *   calculation runs first and refuses a profile-less store; the report inherits the
 *   refusal even for a period with no incidents.
 * - **An incident wholly inside working hours is absent**, not a line of zero hours. The overtime
 *   calculation throws, exactly as earnings' loop swallowed it, and the report keeps the other
 *   incidents.
 *
 * An empty period — no incidents, no holidays — is a valid report with zero incidents and no
 * overtime lines; only its standby lines remain, because those come from the period's dates alone.
 *
 * The report carries no grand total, so it cannot answer one: its lines reconcile with
 * the two calculations instead, which is what `calculations.test.ts` asserts — the standby lines are
 * `onCallPeriods:calculate`'s entries and the grouped hours are the `incidents:calculate` claims.
 */
export function generatePeriodReport(
  periods: PeriodFinder,
  holidays: PeriodHolidayReader,
  profiles: CalculationProfileReader,
  incidents: CalculationIncidentReader,
  rates: CalculationRateReader
) {
  return (input: PeriodId): OnCallPeriodReport => {
    const period = periods.findById(input.id)

    if (period === undefined) {
      throw new OnCallPeriodNotFoundError(input.id)
    }

    const profile = profiles.find()

    if (profile === undefined) {
      throw new ProfileNotFoundError('EngineerProfile not found')
    }

    // One read of the holiday rows serves three answers: the standby calculation, the overtime
    // context and the report's own holiday list. One read serves all three, and the rows
    // are the same either way.
    const holidayRows = holidays.findByPeriodId(period.id)
    const incidentRows = incidents.findByPeriodId(period.id)
    const context = buildOvertimeContext(profile, holidayRows, rates)
    const segments: ReportOvertimeSegment[] = incidentsWithOvertime(incidentRows, context).flatMap(
      ({ incident, entries }) => entries.map((entry) => ({ incidentId: incident.id, entry }))
    )

    return {
      periodId: period.id,
      periodStart: formatApiTimestamp(period.startDateTime),
      periodEnd: formatApiTimestamp(period.endDateTime),
      incidentCount: incidentRows.length,
      incidentIds: incidentRows.map((incident) => incident.id),
      holidays: holidayRows.map(toHolidayResponse),
      standbyLines: standbyEntriesFor(period, profile, holidayRows).map(toDayEntryResponse),
      overtimeLines: groupOvertimeLines(segments).map((line) => ({
        date: formatLocalDate(line.date),
        isAllowanceEntry: line.isAllowanceEntry,
        allowancePercentage:
          line.allowancePercentage === null
            ? null
            : formatDecimal(line.allowancePercentage, RATE_PERCENTAGE_SCALE),
        hours: formatDecimal(line.hours, HOURS_SCALE),
        incidentIds: [...line.incidentIds]
      }))
    }
  }
}
