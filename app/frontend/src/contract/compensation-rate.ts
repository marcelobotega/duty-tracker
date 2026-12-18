import type {
  CompensationRateResponse,
  CompensationRateInput as GeneratedCompensationRateInput,
  CompensationRateEdit as GeneratedCompensationRateEdit,
  CompensationRateList as GeneratedCompensationRateList
} from '../../bindings/github.com/marcelorodrigo/duty-tracker/app/internal/contract/index.js'

/** The rate categories stored in the database, in the contract's order. */
export const RATE_CATEGORIES = [
  'ONCALL_WEEKDAY_SATURDAY',
  'ONCALL_SUNDAY_HOLIDAY',
  'OVERTIME_BASE',
  'OVERTIME_ALLOWANCE'
] as const

export type RateCategory = (typeof RATE_CATEGORIES)[number]

/** The `OvertimeDayType` names; the three base rates have no day type at all. */
export const OVERTIME_DAY_TYPES = ['WEEKDAY', 'SATURDAY', 'SUNDAY_HOLIDAY'] as const

export type OvertimeDayType = (typeof OVERTIME_DAY_TYPES)[number]

export type CompensationRate = CompensationRateResponse

export type CompensationRateList = GeneratedCompensationRateList

export type CompensationRateInput = GeneratedCompensationRateInput

export type CompensationRateEdit = GeneratedCompensationRateEdit
