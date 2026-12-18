import Decimal from 'decimal.js'
import type { StandbyRateType } from '~/contract/earnings'
import type { GroupedOvertimeEntry } from '~/contract/report'
import { plainDecimal } from './decimal'

/**
 * The MyHR plan names and option labels the report prints (#502).
 *
 * The wording is chosen for the form, not for the screen:
 *
 * - **A standby option is named as MyHR names it** (`doc/hr-submission-guide.md`). That is the one
 *   cell the reader has to match against a dropdown, so it is the form's spelling — a hyphen, and the
 *   slash — not the en dash the seed's compensation label carries.
 * - **An allowance line names both option strings MyHR may show for the bracket**:
 *   `Extra Hours <n>% · Hours overtime all <n>%`. The report cannot know which one a reader's form
 *   offers, so it prints both rather than inventing one.
 *
 * A percentage loses the rate column's padding (`'50.0000'` is `50`): it is a rate, not money at two
 * decimals or hours at four, and `50.0000%` is a figure nobody writes on the form.
 */

/** The two plan labels the contribution form offers, verbatim. */
export const STANDBY_PLAN = 'NL Allowances - Standby allowance'

export const OVERTIME_PLAN = 'NL Overtime Hours'

/** The form's two standby options, in the order it offers them. */
export const STANDBY_RATE_TYPES: readonly StandbyRateType[] = [
  'WEEKDAY_SATURDAY',
  'SUNDAY_HOLIDAY'
]

/** The form's standby options, in the guide's spelling, keyed by the rate type that earns them. */
const STANDBY_OPTIONS = {
  WEEKDAY_SATURDAY: 'Monday-Saturday',
  SUNDAY_HOLIDAY: 'Sunday/Holiday'
} as const

export function standbyOptionLabel(rateType: StandbyRateType): string {
  return STANDBY_OPTIONS[rateType]
}

/** `'Overtime hours'` on the base line, both dropdown strings on the allowance line. */
export function overtimeOptionLabel(line: GroupedOvertimeEntry): string {
  if (!line.isAllowanceEntry || line.allowancePercentage === null) {
    return 'Overtime hours'
  }

  const percentage = plainDecimal(new Decimal(line.allowancePercentage))

  return `Extra Hours ${percentage}% · Hours overtime all ${percentage}%`
}
