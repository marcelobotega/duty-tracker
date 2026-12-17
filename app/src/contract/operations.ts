import { z } from 'zod'
import type { OperationName } from './names'
import { calendarFeedPreviewSchema } from './calendar-feed'
import {
  compensationRateEditSchema,
  compensationRateInputSchema,
  compensationRateListSchema,
  compensationRateSchema
} from './compensation-rate'
import { earningsSchema, onCallDayEntriesSchema } from './earnings'
import {
  incidentEditSchema,
  incidentListQuerySchema,
  incidentListSchema,
  incidentLogSchema,
  incidentSchema
} from './incident'
import {
  holidaySchema,
  onCallPeriodListSchema,
  onCallPeriodSchema
} from './on-call-period'
import { overtimeEntriesSchema } from './overtime'
import { pageQuerySchema } from './pagination'
import { onCallPeriodReportSchema } from './report'
import { engineerProfileInputSchema, engineerProfileSchema } from './profile'
import { setupStatusSchema } from './setup'
import { themeSettingsSchema } from './theme'
import { updateCheckResultSchema, updateEnabledSchema, updateStatusSchema } from './update'
import { wallClockTimestamp } from './values'

/**
 * The named operations: one entry per IPC channel, each with the schemas both sides parse against.
 * The key is the channel name, and the preload turns `namespace:method` into a nested method — so
 * `profile:get` is `window.api.profile.get()`.
 *
 * Nothing in this directory may import Electron or Node: the renderer compiles against it too, and
 * `.dependency-cruiser.cjs` fails the build if that ever changes.
 */
export const operations = {
  'profile:create': {
    input: engineerProfileInputSchema,
    output: engineerProfileSchema
  },
  'profile:get': {
    input: z.void(),
    output: engineerProfileSchema
  },
  'profile:update': {
    input: engineerProfileInputSchema,
    output: engineerProfileSchema
  },
  'profile:delete': {
    input: z.void(),
    // The operation returns nothing, and the envelope says so.
    output: z.void()
  },
  // The renderer's one clock read (#500). The main process owns the clock (#488), so a screen asks
  // what the business wall clock says instead of calling `new Date()`: the home and past screens use
  // it to label a period scheduled, active or past.
  'clock:now': {
    input: z.void(),
    output: z.object({ now: wallClockTimestamp })
  },
  // The first-run wizard (#504): whether the shell should show it, the write that records it ran, and
  // the reset that takes the record and the store back to the seed. The status is the store's, not a
  // remembered flag, so a reset makes the wizard due again on the next read.
  'setup:status': {
    input: z.void(),
    output: setupStatusSchema
  },
  'setup:complete': {
    input: z.void(),
    output: setupStatusSchema
  },
  'setup:reset': {
    input: z.void(),
    output: setupStatusSchema
  },
  'theme:get': {
    input: z.void(),
    output: themeSettingsSchema
  },
  'theme:set': {
    input: themeSettingsSchema,
    output: themeSettingsSchema
  },
  'onCallPeriods:list': {
    input: pageQuerySchema,
    output: onCallPeriodListSchema
  },
  'onCallPeriods:get': {
    input: z.object({ id: z.int() }),
    output: onCallPeriodSchema
  },
  'onCallPeriods:create': {
    input: z.object({
      startDateTime: wallClockTimestamp,
      endDateTime: wallClockTimestamp
    }),
    output: onCallPeriodSchema
  },
  'onCallPeriods:update': {
    input: z.object({
      id: z.int(),
      startDateTime: wallClockTimestamp,
      endDateTime: wallClockTimestamp
    }),
    output: onCallPeriodSchema
  },
  'onCallPeriods:delete': {
    input: z.object({ id: z.int() }),
    // The operation returns nothing, and the envelope says so.
    output: z.void()
  },
  'onCallPeriods:getHolidays': {
    input: z.object({ id: z.int() }),
    // A bare array of holidays, with no wrapper around it.
    output: z.array(holidaySchema)
  },
  'onCallPeriods:replaceHolidays': {
    input: z.object({ id: z.int(), holidays: z.array(holidaySchema) }),
    output: z.array(holidaySchema)
  },
  // `POST …/{id}/calculate`: the day entries of a period, and the shared first half of earnings.
  'onCallPeriods:calculate': {
    input: z.object({ id: z.int() }),
    output: onCallDayEntriesSchema
  },
  // `GET …/{id}/earnings`: the money view — standby lines, incident lines, the grand total.
  'onCallPeriods:getEarnings': {
    input: z.object({ id: z.int() }),
    output: earningsSchema
  },
  // `GET …/{id}/report`: the MyHR report — standby lines, holidays and grouped overtime lines.
  'onCallPeriods:getReport': {
    input: z.object({ id: z.int() }),
    output: onCallPeriodReportSchema
  },
  'incidents:log': {
    input: incidentLogSchema,
    output: incidentSchema
  },
  'incidents:list': {
    input: incidentListQuerySchema,
    output: incidentListSchema
  },
  'incidents:get': {
    input: z.object({ id: z.int() }),
    output: incidentSchema
  },
  // `POST …/incidents/{id}/calculate`: the incident's overtime segments and their allowance lines.
  'incidents:calculate': {
    input: z.object({ id: z.int() }),
    output: overtimeEntriesSchema
  },
  'incidents:update': {
    input: incidentEditSchema,
    output: incidentSchema
  },
  'incidents:delete': {
    input: z.object({ id: z.int() }),
    // The operation returns nothing, and the envelope says so.
    output: z.void()
  },
  'compensationRates:list': {
    input: pageQuerySchema,
    output: compensationRateListSchema
  },
  'compensationRates:create': {
    input: compensationRateInputSchema,
    output: compensationRateSchema
  },
  'compensationRates:update': {
    input: compensationRateEditSchema,
    output: compensationRateSchema
  },
  'compensationRates:delete': {
    input: z.object({ id: z.int() }),
    // The operation returns nothing, and the envelope says so.
    output: z.void()
  },
  // `GET /api/v1/calendar-feed/preview`: the feed the profile names, fetched and parsed here.
  'calendarFeed:preview': {
    input: z.void(),
    output: calendarFeedPreviewSchema
  },
  // What Settings → Data prints (#612): this build's version and the version a staged bundle would
  // install. The pane reads it rather than remembering a `update-ready` it may have missed.
  'update:status': {
    input: z.void(),
    output: updateStatusSchema
  },
  // A check asked for from the window, quiet like a background one: the pane prints the answer
  // inline, so no dialog is opened over it.
  'update:check': {
    input: z.void(),
    output: updateCheckResultSchema
  },
  // The self-updater's one write (#507). The banner's and the pane's "Restart to update" call this;
  // main swaps the staged bundle and quits, so the answer is only that the swap was started.
  'update:restart': {
    input: z.void(),
    output: z.void()
  },
  // The notice's Dismiss, recorded in main for this version this launch: it hides the notice in
  // every window this session and changes nothing about the staged bundle or the quit install.
  'update:dismiss': {
    input: z.void(),
    output: updateStatusSchema
  },
  // Settings → Data's automatic-updates switch. Off stops the checks and the quit install; an
  // explicit restart into an already-staged build still works.
  'update:setEnabled': {
    input: updateEnabledSchema,
    output: updateStatusSchema
  },
  'sidebar:set': {
    input: z.object({ open: z.boolean().nullable() }),
    output: z.void()
  },
  // The clipboard write the report's `Copy for MyHR` asks for. The text is the report's JSON as the
  // MyHR extension reads it, and an empty paste is not a value.
  'clipboard:writeText': {
    input: z.object({ text: z.string().min(1) }),
    output: z.void()
  }
} as const satisfies Record<OperationName, unknown>

export type { OperationName } from './names'

export type OperationInput<Name extends OperationName> = z.output<
  (typeof operations)[Name]['input']
>

export type OperationOutput<Name extends OperationName> = z.output<
  (typeof operations)[Name]['output']
>

/**
 * The schemas of one operation, with the parsed types spelled out. The registry needs this shape
 * to hand a handler exactly the input its own schema produced.
 */
export type OperationSchemas<Name extends OperationName> = {
  readonly input: z.ZodType<OperationInput<Name>>
  readonly output: z.ZodType<OperationOutput<Name>>
}
