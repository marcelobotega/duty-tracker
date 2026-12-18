// The earnings wire models are generated from the Go contract.
export type {
  Earnings,
  IncidentEarningLine,
  OnCallDayEntries,
  OnCallDayEntry,
  StandbyEarningLine
} from '../../bindings/github.com/marcelorodrigo/duty-tracker/app/internal/contract/index.js'

/** The two standby rates a day entry can carry. */
export type StandbyRateType = 'WEEKDAY_SATURDAY' | 'SUNDAY_HOLIDAY'
