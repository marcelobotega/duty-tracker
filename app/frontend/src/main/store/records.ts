import type { OvertimeDayType, RateCategory } from '~/contract/compensation-rate'

/**
 * The shapes the five tables hand back and take in. Dates, times, timestamps and money stay the
 * strings the database stores: turning '0.06700' into money for a calculation is the domain's job
 * (`domain/money.ts`), and turning '2026-04-27T09:00' into a wall-clock value is the same job
 * (`domain/local-date-time.ts`). A repository that parsed them here would give the domain two ways
 * to interpret the same column.
 */

/**
 * `compensation_rate.rate_category` and `.overtime_day_type`: the app enums, which the column's
 * CHECK constraints and `contract/compensation-rate.ts` declare too. The contract is the source, so
 * the table, the schemas and the use cases cannot drift apart.
 */
export type { OvertimeDayType, RateCategory } from '~/contract/compensation-rate'

export interface EngineerProfileRecord {
  readonly id: number
  /** Comma-separated, sorted `DayOfWeek` names: `FRIDAY,MONDAY,THURSDAY,TUESDAY,WEDNESDAY`. */
  readonly workingDays: string
  /** `'HH:MM:SS'`, Europe/Amsterdam wall-clock. */
  readonly workStartTime: string
  readonly workEndTime: string
  /** Exact decimal at its stored scale: `'1.00'`. */
  readonly hourlyRate: string
  readonly standbyWeekdaySaturdayPct: string
  readonly standbySundayHolidayPct: string
  readonly calendarFeedUrl: string | null
  /**
   * `'YYYY-MM-DDTHH:MM'`, Europe/Amsterdam wall-clock, or an ISO form with a sub-minute part when
   * the stored row has one (`'2026-12-01T15:36:37.527185'`).
   */
  readonly createdAt: string
}

/** Everything an update may write; `createdAt` is the row's own history, not an editable value. */
export type EngineerProfileValues = Omit<EngineerProfileRecord, 'id' | 'createdAt'>

/** Everything a create writes; the id is the database's, the creation time the business clock's. */
export type EngineerProfileInsert = Omit<EngineerProfileRecord, 'id'>

export interface CompensationRateRecord {
  readonly id: number
  readonly rateCategory: RateCategory
  readonly overtimeDayType: OvertimeDayType | null
  readonly label: string
  /** `'HH:MM:SS'`, or null for a rate that covers the whole day. */
  readonly timeFrom: string | null
  readonly timeTo: string | null
  /** Exact decimal at its stored scale: `'0.0000'` … `'100.0000'`. */
  readonly percentage: string
}

/** Everything a create writes; the id is the database's. */
export type CompensationRateInsert = Omit<CompensationRateRecord, 'id'>

/** The only values an update writes: what the row is stays put. */
export type CompensationRateEdits = Pick<CompensationRateInsert, 'label' | 'percentage'>

export interface OnCallPeriodRecord {
  readonly id: number
  /** `'YYYY-MM-DDTHH:MM'`, Europe/Amsterdam wall-clock (ISO when an import kept a fraction). */
  readonly startDateTime: string
  readonly endDateTime: string
  readonly createdAt: string
}

export type OnCallPeriodValues = Omit<OnCallPeriodRecord, 'id'>

export interface HolidayRecord {
  readonly id: number
  readonly onCallPeriodId: number
  /** `'YYYY-MM-DD'`. */
  readonly date: string
  readonly name: string
}

export type HolidayValues = Omit<HolidayRecord, 'id'>

export interface IncidentRecord {
  readonly id: number
  readonly onCallPeriodId: number
  readonly name: string
  /** `'YYYY-MM-DDTHH:MM'`, Europe/Amsterdam wall-clock (ISO when an import kept a fraction). */
  readonly startDateTime: string
  readonly endDateTime: string
  readonly createdAt: string
}

/** Everything an update may write; `createdAt` and the period a row belongs to stay put. */
export type IncidentValues = Pick<IncidentRecord, 'name' | 'startDateTime' | 'endDateTime'>
