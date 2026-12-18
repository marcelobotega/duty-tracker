import Decimal from 'decimal.js'

/**
 * Exact decimal arithmetic for money and hours. Two rounding rules are deliberate (#473):
 *
 * - Half-up rounding on an exact decimal, never a binary float: `0.1 + 0.2` is not money.
 * - `exactlyAtScale` asserts that a value already fits the requested scale instead of rounding it;
 *   otherwise the reported hours could differ from the segments worked.
 *
 * Runtime precision is left at Decimal's default (20 significant digits) and every rounding step
 * names its own mode, so nothing here depends on a global setting another module might change.
 * Callers choose a scale and rounding mode for every division rather than relying on a default.
 */

/** The scale money is reported at: `15.00`, `0.06700` stays at its stored scale when only read. */
export const MONEY_SCALE = 2

/** The scale standby and allowance hours are reported at: `15.0000`, `2.0000`. */
export const HOURS_SCALE = 4

/** The scale the standby percentage columns keep: `0.06700`, `100.00000`. */
export const PERCENTAGE_SCALE = 5

/**
 * The scale `compensation_rate.percentage` keeps: `50.0000`. The allowance
 * table's own column is one digit shorter than the profile's standby percentages, so it has its own
 * scale rather than borrowing either neighbour's name.
 */
export const RATE_PERCENTAGE_SCALE = 4

/** Thrown when a value cannot be represented exactly at the requested scale. */
export class InexactDecimalError extends Error {
  readonly value: string

  readonly scale: number

  constructor(value: string, scale: number) {
    super(`rounding necessary: ${value} does not fit ${scale} decimal places`)
    this.name = 'InexactDecimalError'
    this.value = value
    this.scale = scale
  }
}

/**
 * A value read from the store, exactly as its TEXT column holds it. `'0.06700'` is 0.06700 and not
 * a float that happens to print the same: the stored scale is part of the value the app emits.
 */
export function fromStoredDecimal(text: string): Decimal {
  return new Decimal(text)
}

/**
 * Uses the shortest string representation of the number before constructing a decimal, avoiding
 * further binary floating-point arithmetic in the standby-hours calculation.
 */
export function fromDouble(raw: number): Decimal {
  return new Decimal(String(raw))
}

/** Rounds money to two decimal places, HALF_UP: money, and every total the app reports. */
export function roundMoney(value: Decimal): Decimal {
  return value.toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP)
}

/** Rounds to four decimal places, HALF_UP: standby hours and overtime hours. */
export function roundHours(value: Decimal): Decimal {
  return value.toDecimalPlaces(HOURS_SCALE, Decimal.ROUND_HALF_UP)
}

/**
 * Rounds to the stored scale: `0.07` reads back as `0.07000`, and a sixth decimal rounds away from
 * zero.
 */
export function roundPercentage(value: Decimal): Decimal {
  return value.toDecimalPlaces(PERCENTAGE_SCALE, Decimal.ROUND_HALF_UP)
}

/** Rounds an allowance rate to its four-place stored scale. */
export function roundRatePercentage(value: Decimal): Decimal {
  return value.toDecimalPlaces(RATE_PERCENTAGE_SCALE, Decimal.ROUND_HALF_UP)
}

/**
 * Returns the value unchanged when it already fits the scale, and throws rather than rounding away
 * a significant difference. Trailing zeros are not a difference: both `1.5000` and `1.5` fit scale
 * 4.
 */
export function exactlyAtScale(value: Decimal, scale: number): Decimal {
  const truncated = value.toDecimalPlaces(scale, Decimal.ROUND_DOWN)

  if (!truncated.equals(value)) {
    throw new InexactDecimalError(value.toString(), scale)
  }

  return value
}

/**
 * The text a value is stored and emitted as: `toFixed(scale)`, so `15` becomes `'15.0000'` and never
 * `'15'`. The golden fixtures compare these strings, so the scale is not cosmetic.
 */
export function formatDecimal(value: Decimal, scale: number): string {
  return value.toFixed(scale)
}
