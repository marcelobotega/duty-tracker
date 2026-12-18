import type { OnCallPeriodResponse } from '../../bindings/github.com/marcelorodrigo/duty-tracker/app/internal/contract/index.js'

export type {
  Holiday,
  NewOnCallPeriod,
  OnCallPeriodList
} from '../../bindings/github.com/marcelorodrigo/duty-tracker/app/internal/contract/index.js'

/** An on-call period as the operations answer it. */
export type OnCallPeriod = OnCallPeriodResponse

/** The range a period update always carries; an update sends both ends. */
export interface OnCallPeriodUpdate {
  id: number
  startDateTime: string
  endDateTime: string
}
