import { describe, expect, it } from 'vitest'
import { calendarOrder, parseWorkingDays, storeWorkingDays } from '../../../src/main/domain/working-days'

describe('working days', () => {
  it('reads the alphabetical column as the set of days it means', () => {
    expect(parseWorkingDays('FRIDAY,MONDAY,THURSDAY,TUESDAY,WEDNESDAY')).toEqual([
      'FRIDAY',
      'MONDAY',
      'THURSDAY',
      'TUESDAY',
      'WEDNESDAY'
    ])
  })

  it('refuses a name that is not a day of the week, rather than answering it', () => {
    expect(() => parseWorkingDays('MONDAY,FUNDAY')).toThrow(/not a day of the week: "FUNDAY"/)
  })

  it('writes the column unique and alphabetical, the way DayOfWeekSetConverter did', () => {
    // A set in any order: the duplicate collapses and the order is the converter's, not the caller's.
    expect(storeWorkingDays(['SUNDAY', 'MONDAY', 'SUNDAY', 'FRIDAY'])).toBe('FRIDAY,MONDAY,SUNDAY')
  })

  it('answers in calendar order from any input order, the way DayOfWeek.getValue() sorted', () => {
    // Alphabetical and calendar order disagree for every day but Friday, so echoing the input in
    // either direction is a different answer: this is the rule, not the spelling.
    expect(calendarOrder(['SUNDAY', 'MONDAY', 'SATURDAY', 'WEDNESDAY'])).toEqual([
      'MONDAY',
      'WEDNESDAY',
      'SATURDAY',
      'SUNDAY'
    ])
    expect(calendarOrder(['WEDNESDAY', 'WEDNESDAY', 'TUESDAY'])).toEqual(['TUESDAY', 'WEDNESDAY'])
  })

  it('keeps the seed’s stored order and the response’s order apart', () => {
    // The wrong implementation this rejects: a response that answers the column as stored. The seed
    // is 'FRIDAY,MONDAY,…', and the response answers 'MONDAY,…' — the round trip has to reorder.
    const column = 'FRIDAY,MONDAY,THURSDAY,TUESDAY,WEDNESDAY'

    expect(calendarOrder(parseWorkingDays(column))).toEqual([
      'MONDAY',
      'TUESDAY',
      'WEDNESDAY',
      'THURSDAY',
      'FRIDAY'
    ])
    expect(storeWorkingDays(calendarOrder(parseWorkingDays(column)))).toBe(column)
  })
})
