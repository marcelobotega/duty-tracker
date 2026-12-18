import type {
  EngineerProfileResponse,
  EngineerProfileInput as GeneratedEngineerProfileInput
} from '../../bindings/github.com/marcelorodrigo/duty-tracker/app/internal/contract/index.js'

/** The `DayOfWeek` names, the same strings the store column holds. */
export const DAYS_OF_WEEK = [
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
  'SUNDAY'
] as const

export type DayOfWeek = (typeof DAYS_OF_WEEK)[number]

/** The engineer profile as the operations answer it. */
export type EngineerProfile = EngineerProfileResponse

/** What `profile:create` and `profile:update` accept. */
export type EngineerProfileInput = GeneratedEngineerProfileInput
