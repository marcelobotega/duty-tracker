import type { EngineerProfile } from '../../contract/profile'
import type { Clock } from '../domain/clock'
import {
  resolveProfileValues,
  validateProfileInput,
  type ProfileInput,
  type ProfileValues
} from '../domain/engineer-profile'
import { ProfileAlreadyExistsError, ProfileNotFoundError } from '../domain/errors'
import { formatLocalDateTime } from '../domain/local-date-time'
import { calendarOrder, parseWorkingDays, storeWorkingDays } from '../domain/working-days'

/**
 * The profile operations (#489), one module for the resource: the guards, the row mapping and
 * the input fallbacks sit together, so the profile's policy is read in one place. The row as
 * the store keeps it — strings, never values — is declared here rather than imported from the
 * store, so the use-case layer cannot reach the database (the #473 dependency rules);
 * `store.profile` satisfies the interfaces structurally.
 */
export interface ProfileRow {
  readonly id: number
  /** Comma-separated `DayOfWeek` names in alphabetical order, as the app converter stored them. */
  readonly workingDays: string
  readonly workStartTime: string
  readonly workEndTime: string
  readonly hourlyRate: string
  readonly standbyWeekdaySaturdayPct: string
  readonly standbySundayHolidayPct: string
  readonly calendarFeedUrl: string | null
}

/** The store columns a create or update writes, in the names `records.ts` gives them. */
export interface ProfileColumns {
  readonly workingDays: string
  readonly workStartTime: string
  readonly workEndTime: string
  readonly hourlyRate: string
  readonly standbyWeekdaySaturdayPct: string
  readonly standbySundayHolidayPct: string
  readonly calendarFeedUrl: string | null
}

/** The row's editable values, which is what an update falls back to for the values it omits. */
export function toProfileValues(row: ProfileRow): ProfileValues {
  return {
    workingDays: parseWorkingDays(row.workingDays),
    workStartTime: row.workStartTime,
    workEndTime: row.workEndTime,
    hourlyRate: row.hourlyRate,
    standbyWeekdaySaturdayPercentage: row.standbyWeekdaySaturdayPct,
    standbyWeekdaySundayHolidayPercentage: row.standbySundayHolidayPct,
    calendarFeedUrl: row.calendarFeedUrl
  }
}

/** `ProfileValues` in the store's column names, with the days written the way app wrote them. */
export function toProfileColumns(values: ProfileValues): ProfileColumns {
  return {
    workingDays: storeWorkingDays(values.workingDays),
    workStartTime: values.workStartTime,
    workEndTime: values.workEndTime,
    hourlyRate: values.hourlyRate,
    standbyWeekdaySaturdayPct: values.standbyWeekdaySaturdayPercentage,
    standbySundayHolidayPct: values.standbyWeekdaySundayHolidayPercentage,
    calendarFeedUrl: values.calendarFeedUrl
  }
}

/**
 * `EngineerProfileResponse`, field for field. The days leave the alphabetical column as the calendar
 * order app answered in, and the decimals leave at the scale the columns keep.
 */
export function toProfileResponse(row: ProfileRow): EngineerProfile {
  return {
    id: row.id,
    workingDays: calendarOrder(parseWorkingDays(row.workingDays)),
    workStartTime: row.workStartTime,
    workEndTime: row.workEndTime,
    hourlyRate: row.hourlyRate,
    standbyWeekdaySaturdayPercentage: row.standbyWeekdaySaturdayPct,
    standbyWeekdaySundayHolidayPercentage: row.standbySundayHolidayPct,
    calendarFeedUrl: row.calendarFeedUrl
  }
}

export interface ProfileReader {
  find(): ProfileRow | undefined
}

export interface ProfileCreator {
  find(): ProfileRow | undefined

  create(values: ProfileColumns & { readonly createdAt: string }): ProfileRow
}

export interface ProfileUpdater {
  find(): ProfileRow | undefined

  update(id: number, values: ProfileColumns): boolean
}

export interface ProfileDeleter {
  find(): ProfileRow | undefined

  /** Returns whether a row was removed. */
  deleteById(id: number): boolean
}

/** Everything the four profile operations need from the store; `store.profile` satisfies it. */
export interface ProfileRepository extends ProfileCreator, ProfileUpdater, ProfileDeleter {}

/**
 * `createProfile` (#489): one profile, created with the defaults for whatever the
 * request leaves out.
 *
 * The existence check comes last, after every field rule: a payload that is both invalid and a
 * second profile answers the invalid field, not the conflict. The row is stamped with the business clock the
 * composition root injects.
 */
export function createProfile(profiles: ProfileCreator, clock: Clock) {
  return (input: ProfileInput): EngineerProfile => {
    const validated = validateProfileInput(input)

    if (profiles.find() !== undefined) {
      throw new ProfileAlreadyExistsError('An engineer profile already exists')
    }

    const created = profiles.create({
      ...toProfileColumns(resolveProfileValues(validated)),
      createdAt: formatLocalDateTime(clock.now())
    })

    return toProfileResponse(created)
  }
}

/**
 * `getProfile` (#489): the profile, or the documented `PROFILE_MISSING` code. Nothing
 * to read is a refusal the window can show, never a crash and never an empty object.
 */
export function getProfile(profiles: ProfileReader): () => EngineerProfile {
  return () => {
    const row = profiles.find()

    if (row === undefined) {
      throw new ProfileNotFoundError()
    }

    return toProfileResponse(row)
  }
}

/**
 * `updateProfile` (#489): the whole profile is written, and the three values a request
 * may omit keep what the row already has — a blank `calendarFeedUrl` clears it, an omitted one keeps
 * it.
 *
 * The field rules run before the row is looked up: an invalid payload on a store
 * with no profile answers the invalid field, not `PROFILE_MISSING`.
 */
export function updateProfile(profiles: ProfileUpdater) {
  return (input: ProfileInput): EngineerProfile => {
    const validated = validateProfileInput(input)
    const existing = profiles.find()

    if (existing === undefined) {
      throw new ProfileNotFoundError()
    }

    profiles.update(
      existing.id,
      toProfileColumns(resolveProfileValues(validated, toProfileValues(existing)))
    )

    const saved = profiles.find()

    if (saved === undefined) {
      throw new Error(`engineer profile ${existing.id} is missing right after it was updated`)
    }

    return toProfileResponse(saved)
  }
}

/**
 * `deleteProfile` (#489) returns nothing; a store with no profile answers `PROFILE_MISSING`, and a
 * delete is the one operation where "nothing to delete" is worth
 * saying out loud over the boundary.
 */
export function deleteProfile(profiles: ProfileDeleter) {
  return (): void => {
    const profile = profiles.find()

    if (profile === undefined) {
      throw new ProfileNotFoundError()
    }

    profiles.deleteById(profile.id)
  }
}

/** The profile operations as the handler map reads them, wired to one repository and the clock. */
export function createProfileHandlers(profiles: ProfileRepository, clock: Clock) {
  return {
    'profile:create': createProfile(profiles, clock),
    'profile:get': getProfile(profiles),
    'profile:update': updateProfile(profiles),
    'profile:delete': deleteProfile(profiles)
  }
}
