import { describe, expect, it } from 'vitest'
import { HolidayAlreadyRegisteredError, HolidayDateOutOfPeriodError } from '../../../src/main/domain/errors'
import { validateHolidays } from '../../../src/main/domain/holiday'
import { parseLocalDate } from '../../../src/main/domain/local-date'

/** A working week whose handover Mondays are both partially inside the period. */
const RANGE = { start: parseLocalDate('2025-12-01'), end: parseLocalDate('2025-12-08') }

const holiday = (date: string, name = 'Company day') => ({ date, name })

describe('validateHolidays', () => {
  it('accepts both handover days and everything between them', () => {
    // The end date is the second handover Monday, which is half inside the period; a rule that
    // compared timestamps instead of dates would refuse it, and the handover fixture depends on it.
    expect(() =>
      validateHolidays(
        [holiday('2025-12-01'), holiday('2025-12-04'), holiday('2025-12-08')],
        RANGE
      )
    ).not.toThrow()
  })

  it('accepts an empty set, which is how a screen clears the holidays', () => {
    expect(() => validateHolidays([], RANGE)).not.toThrow()
  })

  it('refuses every date outside the period, naming the row in the field path', () => {
    let error: unknown

    try {
      validateHolidays([holiday('2025-11-30'), holiday('2025-12-04'), holiday('2025-12-09')], RANGE)
    } catch (caught) {
      error = caught
    }

    expect(error).toBeInstanceOf(HolidayDateOutOfPeriodError)
    expect(error).toMatchObject({
      code: 'HOLIDAY_DATE_OUT_OF_PERIOD',
      message: 'Holiday date must fall within the on-call period 2025-12-01 to 2025-12-08',
      details: [
        {
          field: 'holidays.0.date',
          message: 'Holiday date must fall within the on-call period 2025-12-01 to 2025-12-08'
        },
        {
          field: 'holidays.2.date',
          message: 'Holiday date must fall within the on-call period 2025-12-01 to 2025-12-08'
        }
      ]
    })
  })

  it('refuses a repeated date at the row that repeats it, with the app message', () => {
    let error: unknown

    try {
      validateHolidays(
        [holiday('2025-12-02', 'First'), holiday('2025-12-04'), holiday('2025-12-02', 'Again')],
        RANGE
      )
    } catch (caught) {
      error = caught
    }

    expect(error).toBeInstanceOf(HolidayAlreadyRegisteredError)
    expect(error).toMatchObject({
      code: 'HOLIDAY_ALREADY_REGISTERED',
      message: 'Holiday already registered for this date',
      details: [
        { field: 'holidays.2.date', message: 'Holiday already registered for this date' }
      ]
    })
  })

  it('checks the range before the repeats, so a row that is both answers the range', () => {
    // The two rules cannot share one envelope, so the order has to be a decision: an out-of-range
    // row is wrong wherever it sits, while a repeat is only wrong once the first row is valid.
    expect(() =>
      validateHolidays([holiday('2025-12-20'), holiday('2025-12-20')], RANGE)
    ).toThrow(HolidayDateOutOfPeriodError)
  })
})
