import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Store } from '../../../src/main/store'
import { TempStore } from './temp-store'

const PERIOD = {
  startDateTime: '2026-04-27T00:00',
  endDateTime: '2026-05-04T00:00',
  createdAt: '2026-04-20T10:00'
}

/** The table's own order, which is the default `sort` the list operation starts from. */
const ID_ORDER = [{ field: 'id', direction: 'ASC' }] as const

describe('repositories', () => {
  let temp: TempStore
  let store: Store

  beforeEach(() => {
    temp = new TempStore()
    store = temp.open()
  })

  afterEach(() => {
    temp.dispose()
  })

  describe('profile', () => {
    it('reads the seeded profile back in the format the columns store', () => {
      expect(store.profile.find()).toMatchObject({
        workingDays: 'FRIDAY,MONDAY,THURSDAY,TUESDAY,WEDNESDAY',
        hourlyRate: '1.00',
        standbyWeekdaySaturdayPct: '0.06700'
      })
    })

    it('updates every editable column and keeps the row’s creation time', () => {
      const existing = store.profile.find()
      expect(existing).toBeDefined()

      const { id, createdAt } = existing!

      expect(
        store.profile.update(id, {
          workingDays: 'SATURDAY,SUNDAY',
          workStartTime: '07:30:00',
          workEndTime: '19:45:00',
          hourlyRate: '42.50',
          standbyWeekdaySaturdayPct: '0.07000',
          standbySundayHolidayPct: '0.09000',
          calendarFeedUrl: 'https://example.test/feed.ics'
        })
      ).toBe(true)

      expect(store.profile.find()).toMatchObject({
        workingDays: 'SATURDAY,SUNDAY',
        workStartTime: '07:30:00',
        workEndTime: '19:45:00',
        hourlyRate: '42.50',
        standbyWeekdaySaturdayPct: '0.07000',
        standbySundayHolidayPct: '0.09000',
        calendarFeedUrl: 'https://example.test/feed.ics',
        createdAt
      })
    })

    it('reports false when there is no profile with that id', () => {
      expect(
        store.profile.update(999, {
          workingDays: 'MONDAY',
          workStartTime: '09:00:00',
          workEndTime: '17:00:00',
          hourlyRate: '1.00',
          standbyWeekdaySaturdayPct: '0.06700',
          standbySundayHolidayPct: '0.08400',
          calendarFeedUrl: null
        })
      ).toBe(false)
    })

    it('creates a profile and returns it as stored, with the id the database assigned', () => {
      store.database.run('DELETE FROM engineer_profile')

      const created = store.profile.create({
        workingDays: 'FRIDAY,MONDAY',
        workStartTime: '09:00:00',
        workEndTime: '17:00:00',
        hourlyRate: '1.00',
        standbyWeekdaySaturdayPct: '0.06700',
        standbySundayHolidayPct: '0.08400',
        calendarFeedUrl: null,
        createdAt: '2026-04-20T10:00'
      })

      expect(created).toEqual({
        id: 1,
        workingDays: 'FRIDAY,MONDAY',
        workStartTime: '09:00:00',
        workEndTime: '17:00:00',
        hourlyRate: '1.00',
        standbyWeekdaySaturdayPct: '0.06700',
        standbySundayHolidayPct: '0.08400',
        calendarFeedUrl: null,
        createdAt: '2026-04-20T10:00'
      })
      expect(store.profile.find()).toEqual(created)
    })

    it('deletes the profile and reports whether anything was deleted', () => {
      expect(store.profile.deleteById(1)).toBe(true)
      expect(store.profile.find()).toBeUndefined()
      expect(store.profile.deleteById(1)).toBe(false)
    })
  })

  describe('compensation rates', () => {
    const NEW_RATE = {
      rateCategory: 'OVERTIME_ALLOWANCE',
      overtimeDayType: 'WEEKDAY',
      label: 'Weekday 22:30-22:45',
      timeFrom: '22:30:00',
      timeTo: '22:45:00',
      percentage: '62.5000'
    } as const

    it('reads the seeded table in clock order per day type', () => {
      const allowance = store.rates.findByCategory('OVERTIME_ALLOWANCE')

      expect(allowance).toHaveLength(72)
      expect(allowance[0]).toMatchObject({
        overtimeDayType: 'WEEKDAY',
        timeFrom: '00:00:00',
        timeTo: '01:00:00',
        percentage: '50.0000'
      })
      expect(allowance.at(-1)).toMatchObject({
        overtimeDayType: 'SUNDAY_HOLIDAY',
        timeFrom: '23:00:00'
      })
    })

    it('reads one rate by id and one day type’s slots', () => {
      expect(store.rates.findById(1)).toMatchObject({
        rateCategory: 'ONCALL_WEEKDAY_SATURDAY',
        overtimeDayType: null,
        timeFrom: null,
        percentage: '0.0000'
      })
      expect(store.rates.findById(999)).toBeUndefined()

      const saturday = store.rates.findByCategoryAndOvertimeDayType(
        'OVERTIME_ALLOWANCE',
        'SATURDAY'
      )

      expect(saturday).toHaveLength(24)
      expect(saturday[0]).toMatchObject({ timeFrom: '00:00:00', percentage: '50.0000' })
      expect(saturday.at(-1)).toMatchObject({ timeFrom: '23:00:00', percentage: '75.0000' })
    })

    it('creates an allowance slot and answers it as stored', () => {
      const created = store.rates.create(NEW_RATE)

      expect(created).toEqual({ id: 76, ...NEW_RATE })
      expect(store.rates.count()).toBe(76)
      expect(store.rates.findById(76)).toEqual(created)
    })

    it('lets the unique index refuse a second copy of a slot', () => {
      // The pre-check belongs to the create use case (#490); this is the table's own last word, which
      // is what a race would hit.
      expect(() => store.rates.create(NEW_RATE)).not.toThrow()
      expect(() => store.rates.create(NEW_RATE)).toThrow(/UNIQUE constraint failed: index 'uq_compensation_rate'/)
    })

    it('rewrites the label and the percentage, and nothing else', () => {
      const before = store.rates.findById(4)

      expect(store.rates.update(4, { label: 'Edited', percentage: '62.5000' })).toBe(true)
      expect(store.rates.findById(4)).toEqual({
        ...before,
        label: 'Edited',
        percentage: '62.5000'
      })
      expect(store.rates.update(999, { label: 'Nobody', percentage: '50.0000' })).toBe(false)
    })

    it('deletes a rate and reports whether anything was deleted', () => {
      expect(store.rates.deleteById(4)).toBe(true)
      expect(store.rates.findById(4)).toBeUndefined()
      expect(store.rates.count()).toBe(74)
      expect(store.rates.deleteById(4)).toBe(false)
    })

    it('pages the table and counts it', () => {
      const first = store.rates.findPage({ limit: 3, offset: 0, sorts: ID_ORDER })
      const last = store.rates.findPage({ limit: 3, offset: 72, sorts: ID_ORDER })

      expect(first.map((row) => row.id)).toEqual([1, 2, 3])
      expect(last.map((row) => row.id)).toEqual([73, 74, 75])
      expect(store.rates.count()).toBe(75)
    })

    it('orders percentage as a number, not as the text the column keeps', () => {
      const rows = store.rates.findPage({
        limit: 5,
        offset: 0,
        sorts: [
          { field: 'percentage', direction: 'DESC' },
          { field: 'id', direction: 'ASC' }
        ]
      })

      // '75.0000' sorts above '100.0000' as text: a bare ORDER BY would start with the 75% rows.
      expect(rows.map((row) => row.id)).toEqual([3, 52, 53, 54, 55])
      expect(rows.every((row) => row.percentage === '100.0000')).toBe(true)
    })

    it('orders NULLs where SQLite did: last ascending, first descending', () => {
      const ascending = store.rates.findPage({
        limit: 5,
        offset: 0,
        sorts: [
          { field: 'timeFrom', direction: 'ASC' },
          { field: 'id', direction: 'ASC' }
        ]
      })
      const descending = store.rates.findPage({
        limit: 3,
        offset: 0,
        sorts: [
          { field: 'timeFrom', direction: 'DESC' },
          { field: 'id', direction: 'ASC' }
        ]
      })

      expect(ascending.map((row) => row.id)).toEqual([4, 28, 52, 5, 29])
      expect(descending.map((row) => row.id)).toEqual([1, 2, 3])
    })

    it('refuses a sort on a field the table does not have', () => {
      expect(() =>
        store.rates.findPage({
          limit: 1,
          offset: 0,
          sorts: [{ field: 'label; DROP TABLE compensation_rate', direction: 'ASC' }]
        })
      ).toThrow(/not a column of compensation_rate/)
    })
  })

  describe('on-call periods', () => {
    it('creates a period, returns it as stored and lists it', () => {
      const created = store.periods.create(PERIOD)

      expect(created).toEqual({ id: created.id, ...PERIOD })
      expect(store.periods.findById(created.id)).toEqual(created)
      expect(store.periods.findAll()).toEqual([created])
    })

    it('orders the list by start date', () => {
      const later = store.periods.create({
        startDateTime: '2026-05-04T00:00',
        endDateTime: '2026-05-11T00:00',
        createdAt: '2026-04-20T10:00'
      })
      const earlier = store.periods.create(PERIOD)

      expect(store.periods.findAll().map((period) => period.id)).toEqual([earlier.id, later.id])
    })

    it('deletes a period and reports whether anything was deleted', () => {
      const period = store.periods.create(PERIOD)

      expect(store.periods.deleteById(period.id)).toBe(true)
      expect(store.periods.findById(period.id)).toBeUndefined()
      expect(store.periods.deleteById(period.id)).toBe(false)
    })

    it('deletes the period’s holidays and incidents through the cascade', () => {
      const period = store.periods.create(PERIOD)
      store.holidays.create({ onCallPeriodId: period.id, name: 'Koningsdag', date: '2026-04-27' })
      store.incidents.create({
        onCallPeriodId: period.id,
        name: 'INC-1 Database failover',
        startDateTime: '2026-04-28T02:00',
        endDateTime: '2026-04-28T04:00',
        createdAt: '2026-04-28T05:00'
      })

      store.periods.deleteById(period.id)

      expect(store.holidays.findByPeriodId(period.id)).toEqual([])
      expect(store.incidents.findByPeriodId(period.id)).toEqual([])
    })

    it('rewrites the range and leaves the creation time alone', () => {
      const period = store.periods.create(PERIOD)

      expect(
        store.periods.update(period.id, {
          startDateTime: '2026-04-28T00:00',
          endDateTime: '2026-05-05T00:00'
        })
      ).toBe(true)

      expect(store.periods.findById(period.id)).toEqual({
        id: period.id,
        startDateTime: '2026-04-28T00:00',
        endDateTime: '2026-05-05T00:00',
        createdAt: PERIOD.createdAt
      })
    })

    it('reports false when there is no period with that id', () => {
      expect(
        store.periods.update(999, { startDateTime: PERIOD.startDateTime, endDateTime: PERIOD.endDateTime })
      ).toBe(false)
    })

    it('counts every period, not just the ones on a page', () => {
      expect(store.periods.count()).toBe(0)

      store.periods.create(PERIOD)
      store.periods.create({
        startDateTime: '2026-05-04T00:00',
        endDateTime: '2026-05-11T00:00',
        createdAt: '2026-04-20T10:00'
      })

      expect(store.periods.count()).toBe(2)
    })

    it('pages in the order it is asked for, and only that order', () => {
      const first = store.periods.create(PERIOD)
      const second = store.periods.create({
        startDateTime: '2026-05-04T00:00',
        endDateTime: '2026-05-11T00:00',
        createdAt: '2026-04-20T10:00'
      })
      const third = store.periods.create({
        startDateTime: '2026-05-11T00:00',
        endDateTime: '2026-05-18T00:00',
        createdAt: '2026-04-20T10:00'
      })

      // Every createdAt is the same, so only the tie-breaker can order these rows.
      const page = store.periods.findPage({
        limit: 2,
        offset: 0,
        sorts: [
          { field: 'createdAt', direction: 'DESC' },
          { field: 'id', direction: 'ASC' }
        ]
      })

      expect(page.map((period) => period.id)).toEqual([first.id, second.id])

      const rest = store.periods.findPage({
        limit: 2,
        offset: 2,
        sorts: [{ field: 'startDateTime', direction: 'ASC' }]
      })

      expect(rest.map((period) => period.id)).toEqual([third.id])
    })

    it('refuses a sort field it has no column for, rather than interpolating it', () => {
      expect(() =>
        store.periods.findPage({
          limit: 20,
          offset: 0,
          sorts: [{ field: 'id; DROP TABLE on_call_period', direction: 'ASC' }]
        })
      ).toThrow(/cannot sort on id; DROP TABLE on_call_period/)
    })

    it('treats periods that only touch at the boundary as not overlapping', () => {
      const period = store.periods.create(PERIOD)

      expect(
        store.periods.existsOverlapping(PERIOD.endDateTime, '2026-05-11T00:00', null)
      ).toBe(false)
      expect(
        store.periods.existsOverlapping('2026-04-20T00:00', PERIOD.startDateTime, null)
      ).toBe(false)
      expect(store.periods.existsOverlapping('2026-04-27T00:00', '2026-04-27T01:00', null)).toBe(
        true
      )
      expect(
        store.periods.existsOverlapping('2026-04-20T00:00', '2026-05-11T00:00', period.id)
      ).toBe(false)
    })
  })

  describe('holidays', () => {
    it('adds a holiday and lists the period’s holidays by date', () => {
      const period = store.periods.create(PERIOD)

      store.holidays.create({ onCallPeriodId: period.id, name: 'Hemelvaartsdag', date: '2026-05-14' })
      store.holidays.create({ onCallPeriodId: period.id, name: 'Koningsdag', date: '2026-04-27' })

      expect(store.holidays.findByPeriodId(period.id).map((holiday) => holiday.date)).toEqual([
        '2026-04-27',
        '2026-05-14'
      ])
    })

    it('rejects the same date twice for one period', () => {
      const period = store.periods.create(PERIOD)

      store.holidays.create({ onCallPeriodId: period.id, name: 'Koningsdag', date: '2026-04-27' })

      expect(() =>
        store.holidays.create({ onCallPeriodId: period.id, name: 'Koningsdag again', date: '2026-04-27' })
      ).toThrow(/UNIQUE constraint failed/)
    })

    it('reads the holidays of several periods in one query', () => {
      const first = store.periods.create(PERIOD)
      const second = store.periods.create({
        startDateTime: '2026-05-04T00:00',
        endDateTime: '2026-05-11T00:00',
        createdAt: '2026-04-20T10:00'
      })

      store.holidays.create({ onCallPeriodId: first.id, name: 'Koningsdag', date: '2026-04-27' })
      store.holidays.create({ onCallPeriodId: second.id, name: 'Bevrijdingsdag', date: '2026-05-05' })

      expect(store.holidays.findByPeriodIds([first.id, second.id])).toEqual([
        expect.objectContaining({ onCallPeriodId: first.id, date: '2026-04-27' }),
        expect.objectContaining({ onCallPeriodId: second.id, date: '2026-05-05' })
      ])
      expect(store.holidays.findByPeriodIds([])).toEqual([])
    })

    it('drops the holidays outside the range an update leaves behind', () => {
      const period = store.periods.create(PERIOD)

      store.holidays.create({ onCallPeriodId: period.id, name: 'Before', date: '2026-04-26' })
      store.holidays.create({ onCallPeriodId: period.id, name: 'First day', date: '2026-04-27' })
      store.holidays.create({ onCallPeriodId: period.id, name: 'After', date: '2026-05-05' })

      // Both ends are inclusive: a holiday on the first or the last day of the range survives.
      store.holidays.deleteOutOfRange(period.id, '2026-04-27', '2026-05-04')

      expect(store.holidays.findByPeriodId(period.id).map((holiday) => holiday.name)).toEqual([
        'First day'
      ])
    })

    it('replaces the whole set for a period', () => {
      const period = store.periods.create(PERIOD)
      store.holidays.create({ onCallPeriodId: period.id, name: 'Koningsdag', date: '2026-04-27' })

      const replaced = store.holidays.replaceForPeriod(period.id, [
        { name: 'Bevrijdingsdag', date: '2026-05-05' },
        { name: 'Hemelvaartsdag', date: '2026-05-14' }
      ])

      expect(replaced.map((holiday) => holiday.name)).toEqual(['Bevrijdingsdag', 'Hemelvaartsdag'])
    })

    it('leaves the old set in place when the new one is rejected', () => {
      const period = store.periods.create(PERIOD)
      store.holidays.create({ onCallPeriodId: period.id, name: 'Koningsdag', date: '2026-04-27' })

      // The same date twice: the second insert breaks the unique constraint. Without one
      // transaction around the delete and the inserts, the period would be left with no holiday.
      expect(() =>
        store.holidays.replaceForPeriod(period.id, [
          { name: 'First', date: '2026-05-05' },
          { name: 'Second', date: '2026-05-05' }
        ])
      ).toThrow(/UNIQUE constraint failed/)

      expect(store.holidays.findByPeriodId(period.id).map((holiday) => holiday.name)).toEqual([
        'Koningsdag'
      ])
    })
  })

  describe('incidents', () => {
    it('creates an incident and lists it with its period', () => {
      const period = store.periods.create(PERIOD)
      const incident = {
        onCallPeriodId: period.id,
        name: 'INC-1 Database failover',
        startDateTime: '2026-04-28T02:00',
        endDateTime: '2026-04-28T04:00',
        createdAt: '2026-04-28T05:00'
      }

      const created = store.incidents.create(incident)

      expect(created).toEqual({ id: created.id, ...incident })
      expect(store.incidents.findById(created.id)).toEqual(created)
      expect(store.incidents.findByPeriodId(period.id)).toEqual([created])
    })

    it('updates the name and window but not the creation time', () => {
      const period = store.periods.create(PERIOD)
      const incident = store.incidents.create({
        onCallPeriodId: period.id,
        name: 'INC-1 Database failover',
        startDateTime: '2026-04-28T02:00',
        endDateTime: '2026-04-28T04:00',
        createdAt: '2026-04-28T05:00'
      })

      expect(
        store.incidents.update(incident.id, {
          name: 'INC-1 Database failover (escalated)',
          startDateTime: '2026-04-28T01:30',
          endDateTime: '2026-04-28T04:30'
        })
      ).toBe(true)

      expect(store.incidents.findById(incident.id)).toEqual({
        ...incident,
        name: 'INC-1 Database failover (escalated)',
        startDateTime: '2026-04-28T01:30',
        endDateTime: '2026-04-28T04:30'
      })
    })

    it('deletes an incident and reports whether anything was deleted', () => {
      const period = store.periods.create(PERIOD)
      const incident = store.incidents.create({
        onCallPeriodId: period.id,
        name: 'INC-1 Database failover',
        startDateTime: '2026-04-28T02:00',
        endDateTime: '2026-04-28T04:00',
        createdAt: '2026-04-28T05:00'
      })

      expect(store.incidents.deleteById(incident.id)).toBe(true)
      expect(store.incidents.findByPeriodId(period.id)).toEqual([])
      expect(store.incidents.deleteById(incident.id)).toBe(false)
    })

    describe('paging', () => {
      const SECOND_PERIOD = {
        startDateTime: '2026-05-04T00:00',
        endDateTime: '2026-05-11T00:00',
        createdAt: '2026-04-20T10:00'
      }

      const stored = (periodId: number, name: string, start: string, end: string) =>
        store.incidents.create({
          onCallPeriodId: periodId,
          name,
          startDateTime: start,
          endDateTime: end,
          createdAt: '2026-05-04T12:00'
        })

      /** Two periods and four incidents, in the order a fixture would seed them. */
      function seed(): { first: number; second: number } {
        const first = store.periods.create(PERIOD).id
        const second = store.periods.create(SECOND_PERIOD).id

        stored(first, 'INC-1', '2026-04-28T02:00', '2026-04-28T04:00')
        stored(first, 'INC-2', '2026-04-29T20:00', '2026-04-30T02:00')
        stored(second, 'INC-3', '2026-05-05T10:00', '2026-05-05T12:00')
        stored(second, 'INC-4', '2026-05-06T09:00', '2026-05-06T09:30')

        return { first, second }
      }

      it('pages every incident, in the order asked for, and counts all of them', () => {
        seed()

        const page = store.incidents.findPage({
          limit: 2,
          offset: 0,
          sorts: [{ field: 'startDateTime', direction: 'ASC' }],
          onCallPeriodId: null
        })

        expect(page.map((row) => row.name)).toEqual(['INC-1', 'INC-2'])
        expect(store.incidents.count(null)).toBe(4)
        expect(
          store.incidents
            .findPage({
              limit: 2,
              offset: 2,
              sorts: [{ field: 'startDateTime', direction: 'ASC' }],
              onCallPeriodId: null
            })
            .map((row) => row.name)
        ).toEqual(['INC-3', 'INC-4'])
      })

      it('filters by period, and counts only that period', () => {
        const { first, second } = seed()

        expect(
          store.incidents
            .findPage({
              limit: 10,
              offset: 0,
              sorts: [{ field: 'startDateTime', direction: 'ASC' }],
              onCallPeriodId: second
            })
            .map((row) => row.name)
        ).toEqual(['INC-3', 'INC-4'])
        expect(store.incidents.count(second)).toBe(2)
        expect(store.incidents.count(first)).toBe(2)
      })

      it('orders a column in both directions, and maps it to the API’s field name', () => {
        seed()

        const descending = store.incidents.findPage({
          limit: 2,
          offset: 0,
          sorts: [{ field: 'endDateTime', direction: 'DESC' }],
          onCallPeriodId: null
        })

        expect(descending.map((row) => row.name)).toEqual(['INC-4', 'INC-3'])
        expect(() =>
          store.incidents.findPage({
            limit: 1,
            offset: 0,
            sorts: [{ field: 'name; DROP TABLE incident', direction: 'ASC' }],
            onCallPeriodId: null
          })
        ).toThrow(/it is not a column of incident/)
      })

      it('answers the overlap query against the interval, not the dates', () => {
        const { first } = seed()
        const existing = store.incidents.findByPeriodId(first)[0]

        // INC-1 is 02:00–04:00: both bounds are strict, so touching it is not an overlap.
        expect(
          store.incidents.existsOverlapping(first, '2026-04-28T04:00', '2026-04-28T06:00', null)
        ).toBe(false)
        expect(
          store.incidents.existsOverlapping(first, '2026-04-28T03:59', '2026-04-28T06:00', null)
        ).toBe(true)
        // The row under update is excluded, or an update that keeps its own range would refuse.
        expect(
          store.incidents.existsOverlapping(
            first,
            '2026-04-28T02:00',
            '2026-04-28T04:00',
            existing.id
          )
        ).toBe(false)
        // Another period's incidents are not in the way.
        expect(store.incidents.existsOverlapping(2, '2026-04-28T02:00', '2026-04-28T04:00', null)).toBe(
          false
        )
      })
    })
  })

  describe('the file', () => {
    it('keeps the rows when the store is closed and opened again', () => {
      const period = store.periods.create(PERIOD)
      store.incidents.create({
        onCallPeriodId: period.id,
        name: 'INC-1 Database failover',
        startDateTime: '2026-04-28T02:00',
        endDateTime: '2026-04-28T04:00',
        createdAt: '2026-04-28T05:00'
      })

      temp.close()
      const reopened = temp.open()

      expect(reopened.periods.findAll()).toHaveLength(1)
      expect(reopened.incidents.findByPeriodId(period.id)).toHaveLength(1)
    })
  })
})
