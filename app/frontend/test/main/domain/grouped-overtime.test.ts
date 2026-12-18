import Decimal from 'decimal.js'
import { describe, expect, it } from 'vitest'
import {
  groupOvertimeLines,
  type ReportOvertimeSegment
} from '../../../src/main/domain/grouped-overtime'
import { formatLocalDate, parseLocalDate } from '../../../src/main/domain/local-date'
import { localTime } from '../../../src/main/domain/local-time'
import type { OvertimeEntry } from '../../../src/main/domain/overtime'

/**
 * `groupOvertimeLines` (#496). The cases cover each rule: one line per key, the hours summed rather than
 * re-rounded, the incidents named once each, and the answer in first-seen order.
 */

const APRIL_15 = parseLocalDate('2025-04-15')
const APRIL_16 = parseLocalDate('2025-04-16')

function baseEntry(date = APRIL_15, hours = '2'): OvertimeEntry {
  return {
    date,
    timeFrom: localTime(22, 0),
    timeTo: localTime(23, 0),
    overtimeHours: new Decimal(hours),
    allowanceHours: null,
    allowancePercentage: null,
    isAllowanceEntry: false
  }
}

function allowanceEntry(hours = '1', percentage = '50'): OvertimeEntry {
  return {
    date: APRIL_15,
    timeFrom: localTime(22, 0),
    timeTo: localTime(23, 0),
    overtimeHours: null,
    allowanceHours: new Decimal(hours),
    allowancePercentage: new Decimal(percentage),
    isAllowanceEntry: true
  }
}

function segment(incidentId: number, entry: OvertimeEntry): ReportOvertimeSegment {
  return { incidentId, entry }
}

/** The line as the response would print it, so a failure reads like the fixture body. */
function printable(line: ReturnType<typeof groupOvertimeLines>[number]) {
  return {
    date: formatLocalDate(line.date),
    isAllowanceEntry: line.isAllowanceEntry,
    allowancePercentage: line.allowancePercentage?.toFixed(4) ?? null,
    hours: line.hours.toFixed(4),
    incidentIds: line.incidentIds
  }
}

describe('groupOvertimeLines', () => {
  it('answers no lines for no segments', () => {
    expect(groupOvertimeLines([])).toEqual([])
  })

  it('keeps a single segment as one line at scale 4', () => {
    expect(groupOvertimeLines([segment(10, baseEntry())]).map(printable)).toEqual([
      {
        date: '2025-04-15',
        isAllowanceEntry: false,
        allowancePercentage: null,
        hours: '2.0000',
        incidentIds: [10]
      }
    ])
  })

  it('sums the hours of segments that share a date and option', () => {
    const lines = groupOvertimeLines([
      segment(10, baseEntry(APRIL_15, '1')),
      segment(10, baseEntry(APRIL_15, '1'))
    ])

    expect(lines.map(printable)).toEqual([
      {
        date: '2025-04-15',
        isAllowanceEntry: false,
        allowancePercentage: null,
        hours: '2.0000',
        incidentIds: [10]
      }
    ])
  })

  it('merges two incidents into one line and names each id once, in arrival order', () => {
    const lines = groupOvertimeLines([
      segment(10, baseEntry(APRIL_15, '1')),
      segment(20, baseEntry(APRIL_15, '2'))
    ])

    expect(lines.map(printable)).toEqual([
      {
        date: '2025-04-15',
        isAllowanceEntry: false,
        allowancePercentage: null,
        hours: '3.0000',
        incidentIds: [10, 20]
      }
    ])
  })

  it('does not repeat an id that contributed several segments to one line', () => {
    const lines = groupOvertimeLines([
      segment(42, baseEntry(APRIL_15, '1')),
      segment(42, baseEntry(APRIL_15, '1'))
    ])

    expect(lines[0]!.incidentIds).toEqual([42])
  })

  it('keeps allowance percentages apart on the same date', () => {
    const lines = groupOvertimeLines([
      segment(10, allowanceEntry('1', '25')),
      segment(10, allowanceEntry('2', '50'))
    ])

    expect(lines.map(printable)).toEqual([
      {
        date: '2025-04-15',
        isAllowanceEntry: true,
        allowancePercentage: '25.0000',
        hours: '1.0000',
        incidentIds: [10]
      },
      {
        date: '2025-04-15',
        isAllowanceEntry: true,
        allowancePercentage: '50.0000',
        hours: '2.0000',
        incidentIds: [10]
      }
    ])
  })

  it('keeps a midnight-crossing incident on two dates, in the order the days arrived', () => {
    const lines = groupOvertimeLines([
      segment(10, baseEntry(APRIL_15, '1')),
      segment(10, baseEntry(APRIL_16, '2'))
    ])

    expect(lines.map(printable)).toEqual([
      {
        date: '2025-04-15',
        isAllowanceEntry: false,
        allowancePercentage: null,
        hours: '1.0000',
        incidentIds: [10]
      },
      {
        date: '2025-04-16',
        isAllowanceEntry: false,
        allowancePercentage: null,
        hours: '2.0000',
        incidentIds: [10]
      }
    ])
  })

  it('adds already-rounded segments without re-rounding the total', () => {
    // Two 31-minute segments each claimed one hour upstream; the line is two hours, not one.
    const lines = groupOvertimeLines([
      segment(10, baseEntry(APRIL_15, '1')),
      segment(10, baseEntry(APRIL_15, '1'))
    ])

    expect(lines[0]!.hours.toFixed(4)).toBe('2.0000')
  })

  it('keeps a base line and its allowance line apart', () => {
    const lines = groupOvertimeLines([
      segment(10, baseEntry(APRIL_15, '2')),
      segment(10, allowanceEntry('2', '50'))
    ])

    expect(lines.map(printable)).toEqual([
      {
        date: '2025-04-15',
        isAllowanceEntry: false,
        allowancePercentage: null,
        hours: '2.0000',
        incidentIds: [10]
      },
      {
        date: '2025-04-15',
        isAllowanceEntry: true,
        allowancePercentage: '50.0000',
        hours: '2.0000',
        incidentIds: [10]
      }
    ])
  })
})
