import { existsSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { backUpBeforeMigrating } from '../../../src/main/store/backup'
import { openSqliteDatabase } from '../../../src/main/store/sqlite'
import { migrate, MIGRATIONS, type Migration } from '../../../src/main/store/migrations'
import { TempStore } from './temp-store'

const TABLES = ['engineer_profile', 'compensation_rate', 'on_call_period', 'holiday', 'incident']

describe('migrations', () => {
  let temp: TempStore

  beforeEach(() => {
    temp = new TempStore()
  })

  afterEach(() => {
    temp.dispose()
  })

  it('creates the five tables and records the version it reached', () => {
    const { database } = temp.open()

    const tables = database
      .all<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table'`)
      .map((row) => row.name)

    expect(tables).toEqual(expect.arrayContaining(TABLES))
    expect(database.get<{ user_version: number }>('PRAGMA user_version')).toEqual({
      user_version: MIGRATIONS.length
    })
  })

  it('does not migrate an already migrated file a second time', () => {
    temp.open()
    temp.close()

    const { database, profile, rates } = temp.open()

    // A runner that reruns its migrations would fail on the duplicate index or double the seed.
    expect(database.all('SELECT id FROM engineer_profile')).toHaveLength(1)
    expect(profile.find()?.workingDays).toBe('FRIDAY,MONDAY,THURSDAY,TUESDAY,WEDNESDAY')
    expect(rates.findAll()).toHaveLength(75)
  })

  it('stores every column as TEXT or INTEGER, never as REAL', () => {
    const { database } = temp.open()

    const declared = TABLES.flatMap((table) =>
      database
        .all<{ type: string }>(`PRAGMA table_info(${table})`)
        .map((column) => `${table}.${column.type}`)
    )

    expect(declared).not.toEqual([])
    expect(declared.filter((column) => !/\.(TEXT|INTEGER)$/.test(column))).toEqual([])
  })

  it('keeps the money and percentage strings at their stored scale', () => {
    const { database } = temp.open()

    const rate = database.get<{ percentage: string }>(
      `SELECT percentage FROM compensation_rate WHERE rate_category = 'ONCALL_SUNDAY_HOLIDAY'`
    )
    const profile = database.get<{ hourlyRate: string }>(
      'SELECT hourly_rate AS hourlyRate FROM engineer_profile'
    )

    // A REAL column, or a value stored without quotes, comes back as 0 instead of '0.0000'.
    expect(rate?.percentage).toBe('0.0000')
    expect(profile?.hourlyRate).toBe('1.00')
  })

  it('rejects a rate category the app enum does not have', () => {
    const { database } = temp.open()

    expect(() =>
      database.run(
        `INSERT INTO compensation_rate (rate_category, label, percentage) VALUES ('OVERTIME_BONUS', 'x', '0.0000')`
      )
    ).toThrow(/CHECK constraint failed/)
  })

  it('rejects an overtime day type the app enum does not have', () => {
    const { database } = temp.open()

    expect(() =>
      database.run(
        `INSERT INTO compensation_rate (rate_category, overtime_day_type, label, time_from, time_to, percentage)
         VALUES ('OVERTIME_ALLOWANCE', 'BOXING_DAY', 'x', '00:00:00', '01:00:00', '0.0000')`
      )
    ).toThrow(/CHECK constraint failed/)
  })

  it('rejects a duplicate rate whose nullable columns are both NULL', () => {
    const { database } = temp.open()

    // The seed already holds OVERTIME_BASE with a NULL day type and no window. the database' UNIQUE
    // NULLS NOT DISTINCT refused the copy; a plain unique index here would let SQLite take it,
    // because SQLite compares two NULLs as different values.
    expect(() =>
      database.run(
        `INSERT INTO compensation_rate (rate_category, label, percentage) VALUES ('OVERTIME_BASE', 'Another base rate', '100.0000')`
      )
    ).toThrow(/UNIQUE constraint failed/)
  })

  it('rejects a duplicate hourly slot on the same day type', () => {
    const { database } = temp.open()

    expect(() =>
      database.run(
        `INSERT INTO compensation_rate (rate_category, overtime_day_type, label, time_from, time_to, percentage)
         VALUES ('OVERTIME_ALLOWANCE', 'WEEKDAY', 'Weekday 18:00-19:00 again', '18:00:00', '19:00:00', '35.0000')`
      )
    ).toThrow(/UNIQUE constraint failed/)
  })

  it('seeds the profile the app app shipped', () => {
    const { profile } = temp.open()

    expect(profile.find()).toMatchObject({
      workingDays: 'FRIDAY,MONDAY,THURSDAY,TUESDAY,WEDNESDAY',
      workStartTime: '09:00:00',
      workEndTime: '17:00:00',
      hourlyRate: '1.00',
      standbyWeekdaySaturdayPct: '0.06700',
      standbySundayHolidayPct: '0.08400',
      calendarFeedUrl: null
    })
  })

  it('seeds three base rates and the 72 WCA allowance rows', () => {
    const { rates } = temp.open()

    const allowance = rates.findByCategory('OVERTIME_ALLOWANCE')

    expect(rates.findAll()).toHaveLength(75)
    expect(allowance).toHaveLength(72)
    expect(allowance.filter((rate) => rate.overtimeDayType === 'WEEKDAY')).toHaveLength(24)
    expect(allowance.filter((rate) => rate.overtimeDayType === 'SATURDAY')).toHaveLength(24)
    expect(allowance.filter((rate) => rate.overtimeDayType === 'SUNDAY_HOLIDAY')).toHaveLength(24)
    expect(rates.findByCategory('OVERTIME_BASE')).toMatchObject([
      { percentage: '100.0000', timeFrom: null, timeTo: null, overtimeDayType: null }
    ])
    expect(rates.findByCategory('ONCALL_WEEKDAY_SATURDAY')).toMatchObject([{ percentage: '0.0000' }])
    expect(rates.findByCategory('ONCALL_SUNDAY_HOLIDAY')).toMatchObject([{ percentage: '0.0000' }])
  })

  it('seeds the WCA percentages the scheme prescribes at each boundary', () => {
    const { rates } = temp.open()

    const percentageAt = (dayType: string, timeFrom: string) =>
      rates
        .findByCategory('OVERTIME_ALLOWANCE')
        .find((rate) => rate.overtimeDayType === dayType && rate.timeFrom === timeFrom)?.percentage

    expect(percentageAt('WEEKDAY', '05:00:00')).toBe('50.0000')
    expect(percentageAt('WEEKDAY', '06:00:00')).toBe('0.0000')
    expect(percentageAt('WEEKDAY', '17:00:00')).toBe('0.0000')
    expect(percentageAt('WEEKDAY', '18:00:00')).toBe('35.0000')
    expect(percentageAt('WEEKDAY', '22:00:00')).toBe('50.0000')
    expect(percentageAt('SATURDAY', '21:00:00')).toBe('50.0000')
    expect(percentageAt('SATURDAY', '22:00:00')).toBe('75.0000')
    expect(percentageAt('SUNDAY_HOLIDAY', '00:00:00')).toBe('100.0000')
    expect(percentageAt('SUNDAY_HOLIDAY', '23:00:00')).toBe('100.0000')
  })

  it('repairs a store that ran the seed before the base label was corrected', () => {
    const first = openSqliteDatabase(temp.file)
    migrate(first, MIGRATIONS.slice(0, 2))
    // The original seed wrote a hyphen where the current seed has an en dash.
    first.run(
      `UPDATE compensation_rate SET label = 'On-call Monday-Saturday'
        WHERE rate_category = 'ONCALL_WEEKDAY_SATURDAY'`
    )
    first.close()

    const { rates } = temp.open()

    // 003 runs on the upgrade and puts the label the app seed had back.
    expect(rates.findByCategory('ONCALL_WEEKDAY_SATURDAY')[0]?.label).toBe(
      'On-call Monday–Saturday'
    )
  })

  it('applies pending migrations in one transaction, so a failure lands nothing', () => {
    const database = openSqliteDatabase(temp.file)

    try {
      migrate(database, MIGRATIONS)

      const broken: Migration = {
        version: MIGRATIONS.length + 1,
        name: 'broken',
        sql: `CREATE TABLE probe (id INTEGER PRIMARY KEY); THIS IS NOT SQL;`
      }

      expect(() => migrate(database, [...MIGRATIONS, broken])).toThrow()
      // One transaction for the whole upgrade: the table the failing script managed to create
      // first is gone too, and the file still reports the version it really is.
      expect(database.all(`SELECT name FROM sqlite_master WHERE name = 'probe'`)).toEqual([])
      expect(database.get<{ user_version: number }>('PRAGMA user_version')).toEqual({
        user_version: MIGRATIONS.length
      })
    } finally {
      database.close()
    }
  })

  it('refuses a file written by a newer version of the app', () => {
    const database = openSqliteDatabase(temp.file)

    try {
      migrate(database, MIGRATIONS)
      database.exec('PRAGMA user_version = 99')

      // Opening a newer file read-write would let this build write rows the newer schema cannot
      // read back; the only safe answer is to refuse.
      expect(() => migrate(database, MIGRATIONS)).toThrow(/written by a newer app/)
    } finally {
      database.close()
    }
  })

  it('copies the file before migrating it', () => {
    const first = openSqliteDatabase(temp.file)
    migrate(first, MIGRATIONS.slice(0, 1))
    first.close()

    temp.open()
    temp.close()

    const backup = `${temp.file}.v1.bak`
    expect(existsSync(backup)).toBe(true)

    const restored = openSqliteDatabase(backup)

    try {
      // The copy is the file as it was *before* the upgrade: version 1, schema present, no seed.
      expect(restored.get<{ user_version: number }>('PRAGMA user_version')).toEqual({
        user_version: 1
      })
      expect(restored.all('SELECT id FROM engineer_profile')).toEqual([])
    } finally {
      restored.close()
    }
  })

  it('does not spend a copy on the first run of an empty file', () => {
    temp.open()
    temp.close()

    expect(existsSync(`${temp.file}.v0.bak`)).toBe(false)
  })

  it('refuses to copy a file a reader keeps from being checkpointed', () => {
    const setup = openSqliteDatabase(temp.file)
    migrate(setup, MIGRATIONS)
    setup.close()

    // A second connection holding a read snapshot keeps the pages committed after it in the WAL.
    const reader = openSqliteDatabase(temp.file)
    const writer = openSqliteDatabase(temp.file)

    try {
      reader.exec('BEGIN')
      reader.all('SELECT id FROM engineer_profile')
      writer.run(`INSERT INTO on_call_period (start_date_time, end_date_time, created_at)
                  VALUES ('2026-04-27T00:00', '2026-05-04T00:00', '2026-04-20T10:00')`)

      // Copying now would produce a file that predates the insert, which is worse than no copy.
      expect(() => backUpBeforeMigrating(writer, temp.file, 2)).toThrow(/cannot checkpoint/)
      expect(existsSync(`${temp.file}.v2.bak`)).toBe(false)

      reader.exec('COMMIT')

      // With the reader gone the same call succeeds and the copy holds the committed row.
      expect(backUpBeforeMigrating(writer, temp.file, 2)).toBe(`${temp.file}.v2.bak`)
    } finally {
      reader.close()
      writer.close()
    }
  })
})
