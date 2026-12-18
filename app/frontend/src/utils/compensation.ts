import Decimal from 'decimal.js'
import type { CompensationRate, OvertimeDayType } from '~/contract/compensation-rate'
import { isDecimalText } from '~/utils/decimal'

/** One day type's cell in the allowance table: the row that is edited and what it says. */
export interface DayTypeCell {
  id: number
  /** The exact decimal at the rate column's scale, `'50.0000'`. */
  percentage: string
  label: string
}

/** One slot of the allowance table, with a cell per day type. */
export interface PivotRow {
  /** `'09:00–17:00'`, the slot as the settings table shows it. */
  slot: string
  timeFrom: string
  timeTo: string
  /**
   * `null` when the table has no row for that day type in this slot. A partial slot stays a row:
   * hiding it would hide exactly the cells the screen's add form exists to fill.
   */
  weekday: DayTypeCell | null
  saturday: DayTypeCell | null
  sundayHoliday: DayTypeCell | null
}

/** A slot's boundaries, as the add form takes them from a missing cell. */
export interface SlotDraft {
  overtimeDayType: OvertimeDayType
  /** `'HH:mm'`. */
  timeFrom: string
  timeTo: string
}

/** The day types' names in a slot's label, spelled as the seed spells them. */
export const DAY_TYPE_LABELS: Record<OvertimeDayType, string> = {
  WEEKDAY: 'Weekday',
  SATURDAY: 'Saturday',
  SUNDAY_HOLIDAY: 'Sunday/Holiday'
}

/** `'Weekday 22:00-23:00'`: the seed's label for a slot, which is what a create writes. */
export function rateLabel(
  overtimeDayType: OvertimeDayType,
  timeFrom: string,
  timeTo: string
): string {
  return `${DAY_TYPE_LABELS[overtimeDayType]} ${timeFrom}-${timeTo}`
}

/** `'50.0000'` reads `'50'`: the table prints the percentage, not the column's padding. */
export function displayPercentage(text: string): string {
  return new Decimal(text).toFixed()
}

/** The exact decimal the rate column keeps: `'55'` and `'55.5'` both travel at scale 4. */
export function storedRatePercentage(text: string): string {
  return new Decimal(text).toFixed(4)
}

/**
 * The screen's range for a percentage: the cell clamps a typed value to it. The operation accepts
 * far more — the column's width is the only ceiling there — so a stored value outside the range is
 * still shown, opened and closed; a *change* has to land inside it.
 */
const MAX_PERCENTAGE = new Decimal(100)

/**
 * The text a percentage edit sends: the column's scale when the input is a number in 0–100, and
 * `null` when it is not, so the two places that take a typed percentage answer with one rule.
 */
export function parseRatePercentage(text: string): string | null {
  const trimmed = text.trim()

  if (!isDecimalText(trimmed)) {
    return null
  }

  const value = new Decimal(trimmed)

  return value.greaterThan(MAX_PERCENTAGE) ? null : value.toFixed(4)
}

/** The complaint a refused percentage earns, in the one wording both callers print. */
export const PERCENTAGE_COMPLAINT = 'Enter a percentage between 0 and 100.'

/** A slot's cells in column order, the missing ones included, so the table renders every column. */
export function cellsOf(
  row: PivotRow
): { dayType: OvertimeDayType, cell: DayTypeCell | null }[] {
  return [
    { dayType: 'WEEKDAY', cell: row.weekday },
    { dayType: 'SATURDAY', cell: row.saturday },
    { dayType: 'SUNDAY_HOLIDAY', cell: row.sundayHoliday }
  ]
}

function timeToMinutes(time: string): number {
  const [hours, minutes] = time.split(':')

  return Number(hours ?? 0) * 60 + Number(minutes ?? 0)
}

/**
 * Turns the flat rate table into the settings screen's slots: one row per `timeFrom`/`timeTo`
 * window, one cell per overtime day type. Rows are grouped by the whole slot and not by its start:
 * two windows can begin together and end apart, and collapsing them would file one window's cells
 * under the other's label. A row whose day type or boundaries are missing is not an allowance slot
 * and is skipped, because there is no column it could belong to; a slot that has only some of its
 * three day types stays a row with the others empty. Rows are ordered by start, then end.
 */
export function buildPivotRows(rates: readonly CompensationRate[]): PivotRow[] {
  const slots = new Map<string, PivotRow>()

  for (const rate of rates) {
    if (rate.rateCategory !== 'OVERTIME_ALLOWANCE') {
      continue
    }

    if (rate.timeFrom === null || rate.timeTo === null || rate.overtimeDayType === null) {
      continue
    }

    // The slot's label is its identity: both boundaries, so two windows that share a start stay two
    // rows.
    const key = `${rate.timeFrom}–${rate.timeTo}`
    const row: PivotRow = slots.get(key) ?? {
      slot: key,
      timeFrom: rate.timeFrom,
      timeTo: rate.timeTo,
      weekday: null,
      saturday: null,
      sundayHoliday: null
    }
    slots.set(key, row)

    const cell: DayTypeCell = {
      id: rate.id,
      percentage: rate.percentage,
      label: rate.label
    }

    if (rate.overtimeDayType === 'WEEKDAY') {
      row.weekday = cell
    } else if (rate.overtimeDayType === 'SATURDAY') {
      row.saturday = cell
    } else {
      row.sundayHoliday = cell
    }
  }

  return [...slots.values()].sort(
    (a, b) =>
      timeToMinutes(a.timeFrom) - timeToMinutes(b.timeFrom) ||
      timeToMinutes(a.timeTo) - timeToMinutes(b.timeTo)
  )
}
