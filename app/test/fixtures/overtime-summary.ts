import type { OvertimeEntry } from '../../src/contract/overtime'

/**
 * The inputs and the one sentence `hoursSummary` (`src/main/usecase/incident/calculate.ts`) builds
 * from them. Earnings incident lines and the standalone `incidents:calculate` answer both carry
 * that sentence; the window prints it and builds nothing itself.
 *
 * The entries are contract-shaped — the text the operation answers with, at scale 4; the main
 * suite builds its `Decimal` entries from the same text. `test/fixtures` holds inputs, not test code.
 */

/** One base line of a segment priced at no allowance slot. */
export function baseLine(overtimeHours: string): OvertimeEntry {
  return {
    incidentId: 1,
    overtimeHours,
    allowanceHours: null,
    allowancePercentage: null,
    date: '2025-12-06',
    timeFrom: '21:00:00',
    timeTo: '22:00:00',
    isAllowanceEntry: false
  }
}

/** One allowance line: the same hours, priced at one rate slot's percentage. */
export function allowanceLine(
  allowanceHours: string,
  allowancePercentage: string
): OvertimeEntry {
  return {
    incidentId: 1,
    overtimeHours: null,
    allowanceHours,
    allowancePercentage,
    date: '2025-12-06',
    timeFrom: '21:00:00',
    timeTo: '22:00:00',
    isAllowanceEntry: true
  }
}

export interface OvertimeSummaryCase {
  readonly name: string
  readonly entries: readonly OvertimeEntry[]
  readonly summary: string
}

export const OVERTIME_SUMMARY_CASES: readonly OvertimeSummaryCase[] = [
  {
    // `overtime-saturday-two-allowance-slots`' segments: each rate row is its own pair, the base
    // hours are additive, and the percentages come highest first.
    name: 'groups the allowance hours by percentage, highest first',
    entries: [
      baseLine('1.0000'),
      allowanceLine('1.0000', '50.0000'),
      baseLine('1.0000'),
      allowanceLine('1.0000', '75.0000'),
      baseLine('1.0000'),
      allowanceLine('1.0000', '75.0000')
    ],
    summary: '3h overtime + 2h 75% allowance + 1h 50% allowance'
  },
  {
    name: 'names the base hours alone when no slot priced them',
    entries: [baseLine('2.0000')],
    summary: '2h overtime'
  },
  {
    // A float sum answers `0.30000000000000004`, and the screen would print it.
    name: 'adds at scale 4',
    entries: [baseLine('0.1000'), baseLine('0.2000'), allowanceLine('0.1000', '35.0000')],
    summary: '0.3h overtime + 0.1h 35% allowance'
  },
  {
    name: 'keeps the halves the trailing zeros hid',
    entries: [baseLine('2.5000'), allowanceLine('0.5000', '35.0000')],
    summary: '2.5h overtime + 0.5h 35% allowance'
  },
  {
    name: 'answers nothing for no entries',
    entries: [],
    summary: ''
  }
]
