import type { Database } from './database'
import { migrate, MIGRATIONS } from './migrations'
import type {
  CompensationRateRecord,
  EngineerProfileRecord,
  HolidayRecord,
  IncidentRecord,
  OnCallPeriodRecord
} from './records'
import { openSqliteDatabase } from './sqlite'

/**
 * The five tables as one value, each table in id order.
 *
 * This is the store's whole-state seam: `holdsOnlySeed` compares it with what a fresh migration
 * produces, so a reset and the first-run check share one definition of what the seed is.
 */
export interface StoreState {
  readonly profile: EngineerProfileRecord | null
  readonly compensationRates: readonly CompensationRateRecord[]
  readonly onCallPeriods: readonly OnCallPeriodRecord[]
  readonly holidays: readonly HolidayRecord[]
  readonly incidents: readonly IncidentRecord[]
}

export interface StateRepository {
  /**
   * Whether the store still holds exactly what the migrations seeded — the reference profile and the
   * 75-row rate table, with no on-call history. The seed is not user data; anything the user wrote (a
   * period, an edited rate, a different profile) is. Comparing with a database built from the same
   * migrations keeps that definition honest without a second copy of the seed in code.
   */
  holdsOnlySeed(): boolean

  /**
   * Puts the store back to what the migrations left — the seed's five tables and no recorded settings
   * — in one transaction. This is the first-run state (#504), so the setup record goes with it and the
   * wizard is due again; it is the reset a store with history needs to be walked through setup once
   * more, and there is no undo.
   */
  resetToSeed(): void
}

const COLUMNS = {
  profile: `id,
    working_days                 AS workingDays,
    work_start_time              AS workStartTime,
    work_end_time                AS workEndTime,
    hourly_rate                  AS hourlyRate,
    standby_weekday_saturday_pct AS standbyWeekdaySaturdayPct,
    standby_sunday_holiday_pct   AS standbySundayHolidayPct,
    calendar_feed_url            AS calendarFeedUrl,
    created_at                   AS createdAt`,
  rates: `id,
    rate_category     AS rateCategory,
    overtime_day_type AS overtimeDayType,
    label,
    time_from         AS timeFrom,
    time_to           AS timeTo,
    percentage`,
  periods: `id,
    start_date_time AS startDateTime,
    end_date_time   AS endDateTime,
    created_at      AS createdAt`,
  holidays: `id,
    on_call_period_id AS onCallPeriodId,
    date,
    name`,
  incidents: `id,
    on_call_period_id AS onCallPeriodId,
    name,
    start_date_time   AS startDateTime,
    end_date_time     AS endDateTime,
    created_at        AS createdAt`
} as const

/** Read in the same order both sides of the `holdsOnlySeed` comparison, so equality is textual. */
const ID_ORDER = 'ORDER BY id'

export function createStateRepository(database: Database): StateRepository {
  return {
    holdsOnlySeed: () => sameState(readState(database), seededState()),

    resetToSeed() {
      // Read (and migrate) the reference store before the transaction opens: this connection is not
      // allowed to nest one.
      const seed = seededState()

      database.transaction(() => {
        emptyEveryTable(database)
        writeState(database, seed)
      })
    }
  }
}

/**
 * Every table the schema holds, and not just the five this file knows: a reset reaches the recorded
 * settings too, and a table a later migration adds must not survive one because nobody remembered to
 * list it here. Read from `sqlite_master`, so the list is the database's. The order is the schema's own
 * — a parent's delete cascades to its children (`ON DELETE CASCADE`).
 */
function emptyEveryTable(database: Database): void {
  const tables = database
    .all<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`
    )
    .map((row) => row.name)

  for (const table of tables) {
    database.exec(`DELETE FROM ${table}`)
  }
}

/** The five tables in id order, emptied and rewritten with `state`. Runs inside the caller's transaction. */
function writeState(database: Database, state: StoreState): void {
  database.exec('DELETE FROM incident')
  database.exec('DELETE FROM holiday')
  database.exec('DELETE FROM on_call_period')
  database.exec('DELETE FROM compensation_rate')
  database.exec('DELETE FROM engineer_profile')

  if (state.profile !== null) {
    database.run(
      `INSERT INTO engineer_profile
         (id, working_days, work_start_time, work_end_time, hourly_rate,
          standby_weekday_saturday_pct, standby_sunday_holiday_pct, calendar_feed_url, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      state.profile.id,
      state.profile.workingDays,
      state.profile.workStartTime,
      state.profile.workEndTime,
      state.profile.hourlyRate,
      state.profile.standbyWeekdaySaturdayPct,
      state.profile.standbySundayHolidayPct,
      state.profile.calendarFeedUrl,
      state.profile.createdAt
    )
  }

  for (const rate of state.compensationRates) {
    database.run(
      `INSERT INTO compensation_rate
         (id, rate_category, overtime_day_type, label, time_from, time_to, percentage)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      rate.id,
      rate.rateCategory,
      rate.overtimeDayType,
      rate.label,
      rate.timeFrom,
      rate.timeTo,
      rate.percentage
    )
  }

  for (const period of state.onCallPeriods) {
    database.run(
      `INSERT INTO on_call_period (id, start_date_time, end_date_time, created_at)
       VALUES (?, ?, ?, ?)`,
      period.id,
      period.startDateTime,
      period.endDateTime,
      period.createdAt
    )
  }

  for (const holiday of state.holidays) {
    database.run(
      `INSERT INTO holiday (id, on_call_period_id, name, date) VALUES (?, ?, ?, ?)`,
      holiday.id,
      holiday.onCallPeriodId,
      holiday.name,
      holiday.date
    )
  }

  for (const incident of state.incidents) {
    database.run(
      `INSERT INTO incident
         (id, on_call_period_id, name, start_date_time, end_date_time, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      incident.id,
      incident.onCallPeriodId,
      incident.name,
      incident.startDateTime,
      incident.endDateTime,
      incident.createdAt
    )
  }
}

/** One transaction, so a read cannot see a row written between two of the five reads. */
function readState(database: Database): StoreState {
  return database.transaction(() => ({
    profile:
      database.get<EngineerProfileRecord>(
        `SELECT ${COLUMNS.profile} FROM engineer_profile ${ID_ORDER} LIMIT 1`
      ) ?? null,
    compensationRates: database.all<CompensationRateRecord>(
      `SELECT ${COLUMNS.rates} FROM compensation_rate ${ID_ORDER}`
    ),
    onCallPeriods: database.all<OnCallPeriodRecord>(
      `SELECT ${COLUMNS.periods} FROM on_call_period ${ID_ORDER}`
    ),
    holidays: database.all<HolidayRecord>(`SELECT ${COLUMNS.holidays} FROM holiday ${ID_ORDER}`),
    incidents: database.all<IncidentRecord>(
      `SELECT ${COLUMNS.incidents} FROM incident ${ID_ORDER}`
    )
  }))
}

/**
 * What a freshly migrated store holds. The same migrations run against an in-memory database, so the
 * comparison follows a changed seed instead of drifting from it.
 */
function seededState(): StoreState {
  const database = openSqliteDatabase(':memory:')

  try {
    migrate(database, MIGRATIONS)

    return readState(database)
  } finally {
    database.close()
  }
}

function sameState(left: StoreState, right: StoreState): boolean {
  return (
    JSON.stringify(left.profile) === JSON.stringify(right.profile) &&
    JSON.stringify(left.compensationRates) === JSON.stringify(right.compensationRates) &&
    JSON.stringify(left.onCallPeriods) === JSON.stringify(right.onCallPeriods) &&
    JSON.stringify(left.holidays) === JSON.stringify(right.holidays) &&
    JSON.stringify(left.incidents) === JSON.stringify(right.incidents)
  )
}
