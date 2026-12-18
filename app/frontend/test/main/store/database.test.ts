import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MIGRATIONS } from '../../../src/main/store/migrations'
import { TempStore } from './temp-store'

describe('the database seam', () => {
  let temp: TempStore

  beforeEach(() => {
    temp = new TempStore()
  })

  afterEach(() => {
    temp.dispose()
  })

  it('opens the connection with WAL and foreign keys on', () => {
    const { database } = temp.open()

    // Defaults are `wal`-less and foreign-key-less, so both rows are what the pragmas wrote.
    expect(database.get<{ journal_mode: string }>('PRAGMA journal_mode')).toEqual({
      journal_mode: 'wal'
    })
    expect(database.get<{ foreign_keys: number }>('PRAGMA foreign_keys')).toEqual({
      foreign_keys: 1
    })
  })

  it('takes a period’s holidays and incidents with it when the period is deleted', () => {
    const { database, periods, holidays, incidents } = temp.open()

    const period = periods.create({
      startDateTime: '2026-04-27T00:00',
      endDateTime: '2026-05-04T00:00',
      createdAt: '2026-04-20T10:00'
    })
    holidays.create({ onCallPeriodId: period.id, name: 'Koningsdag', date: '2026-04-27' })
    incidents.create({
      onCallPeriodId: period.id,
      name: 'INC-1 Database failover',
      startDateTime: '2026-04-28T02:00',
      endDateTime: '2026-04-28T04:00',
      createdAt: '2026-04-28T05:00'
    })

    database.run('DELETE FROM on_call_period WHERE id = ?', period.id)

    // A cascade that is declared but not enforced leaves both rows behind, pointing at nothing.
    expect(holidays.findByPeriodId(period.id)).toEqual([])
    expect(incidents.findByPeriodId(period.id)).toEqual([])
  })

  it('refuses a holiday for a period that does not exist', () => {
    const { holidays } = temp.open()

    expect(() =>
      holidays.create({ onCallPeriodId: 999, name: 'Tweede Kerstdag', date: '2026-12-26' })
    ).toThrow(/FOREIGN KEY constraint failed/)
  })

  it('commits every write of a transaction together', () => {
    const { database } = temp.open()

    database.transaction(() => {
      database.run(`INSERT INTO on_call_period (start_date_time, end_date_time, created_at)
                    VALUES ('2026-04-27T00:00', '2026-05-04T00:00', '2026-04-20T10:00')`)
      database.run(`INSERT INTO on_call_period (start_date_time, end_date_time, created_at)
                    VALUES ('2026-05-04T00:00', '2026-05-11T00:00', '2026-04-20T10:00')`)
    })

    expect(database.all('SELECT id FROM on_call_period')).toHaveLength(2)
  })

  it('rolls the whole transaction back when the work throws', () => {
    const { database } = temp.open()

    expect(() =>
      database.transaction(() => {
        database.run(`INSERT INTO on_call_period (start_date_time, end_date_time, created_at)
                      VALUES ('2026-04-27T00:00', '2026-05-04T00:00', '2026-04-20T10:00')`)
        throw new Error('the second write failed')
      })
    ).toThrow('the second write failed')

    expect(database.all('SELECT id FROM on_call_period')).toEqual([])
    // The connection still works afterwards, so the rollback ended the transaction cleanly.
    expect(database.get<{ user_version: number }>('PRAGMA user_version')?.user_version).toBe(
      MIGRATIONS.length
    )
  })

  it('refuses to nest one transaction inside another', () => {
    const { database } = temp.open()

    expect(() => database.transaction(() => database.transaction(() => undefined))).toThrow(
      /cannot nest/
    )
  })
})
