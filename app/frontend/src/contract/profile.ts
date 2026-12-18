import { z } from 'zod'
import { decimalString, timeOfDay } from './values'

/** The `DayOfWeek` names, the same strings the app enum serialised and the store column holds. */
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

// Every value is TEXT in the store, so each schema checks the format the columns promise
// (`contract/values.ts`). None of these parse anything: turning '1.00' into money is the domain's job
// (#488). This is the app `EngineerProfileResponse` field for field; the row's `created_at` is the
// store's own history and the response never carried it.
export const engineerProfileSchema = z.object({
  id: z.int(),
  workingDays: z.array(z.enum(DAYS_OF_WEEK)),
  workStartTime: timeOfDay,
  workEndTime: timeOfDay,
  hourlyRate: decimalString,
  standbyWeekdaySaturdayPercentage: decimalString,
  standbyWeekdaySundayHolidayPercentage: decimalString,
  calendarFeedUrl: z.string().nullable()
})

export type EngineerProfile = z.infer<typeof engineerProfileSchema>

/**
 * What `profile:create` and `profile:update` accept. Every field is optional and nullable because
 * the app request records were: a missing value and an explicit `null` reached the same validator,
 * so the domain — not the schema — decides what is too little. `workingDays` is a set in any order:
 * a duplicate collapses and the response comes back in calendar order (`domain/working-days.ts`).
 */
export const engineerProfileInputSchema = z.object({
  workingDays: z.array(z.enum(DAYS_OF_WEEK)).nullish(),
  workStartTime: timeOfDay.nullish(),
  workEndTime: timeOfDay.nullish(),
  hourlyRate: decimalString.nullish(),
  standbyWeekdaySaturdayPercentage: decimalString.nullish(),
  standbyWeekdaySundayHolidayPercentage: decimalString.nullish(),
  calendarFeedUrl: z.string().nullish()
})

export type EngineerProfileInput = z.output<typeof engineerProfileInputSchema>
