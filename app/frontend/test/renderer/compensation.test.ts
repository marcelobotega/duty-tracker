import { describe, expect, it } from 'vitest'
import type {
  CompensationRate,
  OvertimeDayType
} from '../../src/contract/compensation-rate'
import {
  buildPivotRows,
  cellsOf,
  displayPercentage,
  parseRatePercentage,
  rateLabel,
  storedRatePercentage
} from '~/utils/compensation'

function slot(
  id: number,
  overtimeDayType: OvertimeDayType,
  timeFrom: string,
  timeTo: string,
  percentage: string
): CompensationRate {
  return {
    id,
    rateCategory: 'OVERTIME_ALLOWANCE',
    overtimeDayType,
    label: rateLabel(overtimeDayType, timeFrom, timeTo),
    timeFrom,
    timeTo,
    percentage
  }
}

const BASE_RATE: CompensationRate = {
  id: 1,
  rateCategory: 'OVERTIME_BASE',
  overtimeDayType: null,
  label: 'Overtime base rate',
  timeFrom: null,
  timeTo: null,
  percentage: '100.0000'
}

describe('buildPivotRows', () => {
  it('puts a slot’s three day types side by side, in the order of the slot’s start', () => {
    const rows = buildPivotRows([
      slot(13, 'SUNDAY_HOLIDAY', '22:00', '23:00', '100.0000'),
      slot(4, 'WEEKDAY', '09:00', '10:00', '0.0000'),
      slot(7, 'SATURDAY', '22:00', '23:00', '75.0000'),
      slot(5, 'SATURDAY', '09:00', '10:00', '50.0000'),
      slot(11, 'WEEKDAY', '22:00', '23:00', '50.0000'),
      slot(6, 'SUNDAY_HOLIDAY', '09:00', '10:00', '100.0000')
    ])

    expect(rows.map((row) => row.slot)).toEqual(['09:00–10:00', '22:00–23:00'])
    expect(rows[0]?.weekday?.id).toBe(4)
    expect(rows[0]?.saturday?.id).toBe(5)
    expect(rows[0]?.sundayHoliday?.id).toBe(6)
    expect(rows[1]?.saturday?.percentage).toBe('75.0000')
  })

  it('keeps windows that start together and end apart as separate rows', () => {
    // Grouping by the start alone would file one window's cells under the other's label, and the
    // row it lost would take a day type with it.
    const rows = buildPivotRows([
      slot(30, 'SATURDAY', '09:00', '17:00', '75.0000'),
      slot(31, 'WEEKDAY', '09:00', '12:00', '50.0000'),
      slot(32, 'WEEKDAY', '08:00', '09:00', '0.0000')
    ])

    expect(rows.map((row) => row.slot)).toEqual([
      '08:00–09:00',
      '09:00–12:00',
      '09:00–17:00'
    ])
    expect(rows[1]?.weekday?.id).toBe(31)
    expect(rows[1]?.saturday).toBeNull()
    expect(rows[2]?.weekday).toBeNull()
    expect(rows[2]?.saturday?.id).toBe(30)
  })

  it('keeps a slot that has only some of its day types, with the rest empty', () => {
    // A stored table can be missing rows; hiding a half-filled slot would
    // hide exactly the cell the screen's add form exists to fill.
    const rows = buildPivotRows([slot(4, 'WEEKDAY', '18:00', '20:00', '35.0000')])

    expect(rows).toHaveLength(1)
    expect(rows[0]?.weekday?.id).toBe(4)
    expect(rows[0]?.saturday).toBeNull()
    expect(rows[0]?.sundayHoliday).toBeNull()
  })

  it('skips the base rates and the rows that are not a slot', () => {
    const rows = buildPivotRows([
      BASE_RATE,
      { ...slot(15, 'WEEKDAY', '22:00', '23:00', '10.0000'), overtimeDayType: null },
      { ...slot(16, 'WEEKDAY', '22:00', '23:00', '10.0000'), timeFrom: null, timeTo: null }
    ])

    expect(rows).toEqual([])
  })
})

describe('the allowance table’s text', () => {
  it('labels a slot the way the seed does', () => {
    expect(rateLabel('WEEKDAY', '22:00', '23:00')).toBe('Weekday 22:00-23:00')
    expect(rateLabel('SUNDAY_HOLIDAY', '00:00', '01:00')).toBe('Sunday/Holiday 00:00-01:00')
  })

  it('prints a percentage without the column’s padding', () => {
    expect(displayPercentage('50.0000')).toBe('50')
    expect(displayPercentage('62.5000')).toBe('62.5')
    expect(displayPercentage('0.0670')).toBe('0.067')
  })

  it('sends a percentage at the column’s scale', () => {
    expect(storedRatePercentage('55')).toBe('55.0000')
    expect(storedRatePercentage('55.5')).toBe('55.5000')
    expect(storedRatePercentage('0.067')).toBe('0.0670')
  })

  it('takes a typed percentage only inside the screen’s range', () => {
    expect(parseRatePercentage('50')).toBe('50.0000')
    expect(parseRatePercentage(' 62.5 ')).toBe('62.5000')
    expect(parseRatePercentage('0')).toBe('0.0000')
    expect(parseRatePercentage('100')).toBe('100.0000')

    // Not a number, and outside the screen's range. The operation accepts more, so
    // a stored value above 100 is still shown and left alone — but a change has to land inside.
    expect(parseRatePercentage('fifty')).toBeNull()
    expect(parseRatePercentage('100.5')).toBeNull()
    expect(parseRatePercentage('')).toBeNull()
  })
})

describe('cellsOf', () => {
  it('names a row’s three columns in the order the table prints them, empty ones included', () => {
    const [row] = buildPivotRows([slot(4, 'WEEKDAY', '18:00', '20:00', '35.0000')])
    const columns = cellsOf(row!)

    expect(columns.map((column) => column.dayType)).toEqual([
      'WEEKDAY',
      'SATURDAY',
      'SUNDAY_HOLIDAY'
    ])
    expect(columns[0]?.cell?.id).toBe(4)
    expect(columns[1]?.cell).toBeNull()
    expect(columns[2]?.cell).toBeNull()
  })
})
