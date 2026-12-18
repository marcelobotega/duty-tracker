import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Store } from '../../../src/main/store'
import { updateOnCallPeriod } from '../../../src/main/usecase/on-call-period'
import { TempStore } from '../store/temp-store'

const PERIOD = {
  startDateTime: '2025-12-01T14:00',
  endDateTime: '2025-12-08T14:00',
  createdAt: '2026-01-05T14:00'
}

const SHORTER = { startDateTime: '2025-12-01T14:00', endDateTime: '2025-12-05T14:00' }

describe('updateOnCallPeriod', () => {
  let temp: TempStore
  let store: Store

  beforeEach(() => {
    temp = new TempStore()
    store = temp.open()
  })

  afterEach(() => {
    temp.dispose()
  })

  it('stores the new range and the pruned holidays together, or neither', () => {
    const period = store.periods.create(PERIOD)
    store.holidays.create({ onCallPeriodId: period.id, name: 'Inside', date: '2025-12-05' })
    store.holidays.create({ onCallPeriodId: period.id, name: 'Past the new end', date: '2025-12-06' })

    // The prune runs inside the transaction and then the read fails: without the transaction the
    // shortened range would be stored while the holiday outside it stayed attached.
    const holidays = {
      findByPeriodId: (periodId: number) => store.holidays.findByPeriodId(periodId),
      deleteOutOfRange: (periodId: number, from: string, to: string) => {
        store.holidays.deleteOutOfRange(periodId, from, to)

        throw new Error('the period could not be re-read')
      }
    }

    const update = updateOnCallPeriod(store.periods, holidays, store.database)

    expect(() => update({ id: period.id, ...SHORTER })).toThrow('the period could not be re-read')

    expect(store.periods.findById(period.id)).toEqual(period)
    expect(store.holidays.findByPeriodId(period.id).map((holiday) => holiday.name)).toEqual([
      'Inside',
      'Past the new end'
    ])
  })

  it('answers the saved period with the holidays the new range keeps', () => {
    const period = store.periods.create(PERIOD)
    store.holidays.create({ onCallPeriodId: period.id, name: 'Inside', date: '2025-12-05' })
    store.holidays.create({ onCallPeriodId: period.id, name: 'Past the new end', date: '2025-12-06' })

    const update = updateOnCallPeriod(store.periods, store.holidays, store.database)

    expect(update({ id: period.id, ...SHORTER })).toEqual({
      id: period.id,
      startDateTime: '2025-12-01T14:00:00',
      endDateTime: '2025-12-05T14:00:00',
      holidays: [{ date: '2025-12-05', name: 'Inside' }],
      createdAt: '2026-01-05T14:00:00'
    })
  })
})
