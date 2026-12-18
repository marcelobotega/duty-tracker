import Decimal from 'decimal.js'
import { HOURS_SCALE, exactlyAtScale } from './money'

/**
 * Claimable hours for one overtime segment: round the duration up to a whole hour, with a minimum of
 * one hour, then represent it at the four-place hours scale without further rounding. The value is an
 * integer, so failure of the scale check indicates an unexpected change in this calculation (#495).
 */
export function claimableOvertimeHours(durationMinutes: number): Decimal {
  const wholeHours = Math.max(1, Math.ceil(durationMinutes / 60.0))

  return exactlyAtScale(new Decimal(wholeHours), HOURS_SCALE)
}
