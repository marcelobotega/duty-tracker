import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fixedClock } from '../../../src/main/domain/clock'
import { registerOperations } from '../../../src/main/ipc'
import { createHandlers } from '../../../src/main/ipc/handlers'
import type { Store } from '../../../src/main/store'
import { createBridge } from '../../../src/preload/bridge'
import { TempStore } from '../store/temp-store'
import { FakeRegistrar } from '../ipc/fake-registrar'
import { unavailableCalendarFeed } from '../support/calendar-feed'
import { ignoreTheme } from '../support/theme'

/** 13:00Z is 14:00 in Amsterdam, the minute every created row is stamped with. */
const STAMP = '2026-01-05T14:00'

const PROFILE = {
  id: 1,
  workingDays: ['MONDAY', 'FRIDAY'],
  workStartTime: '09:00:00',
  workEndTime: '17:00:00',
  hourlyRate: '1.00',
  standbyWeekdaySaturdayPercentage: '0.06700',
  standbyWeekdaySundayHolidayPercentage: '0.08400',
  calendarFeedUrl: null
}

describe('the profile operations', () => {
  let temp: TempStore
  let store: Store
  let registrar: FakeRegistrar

  const invoke = (channel: string, payload?: unknown) => registrar.invoke(channel, payload)

  /** The store as a first run leaves it: no profile, and nothing a create could collide with. */
  const removeSeededProfile = (): void => {
    store.database.run('DELETE FROM engineer_profile')
  }

  beforeEach(() => {
    temp = new TempStore()
    store = temp.open()
    registrar = new FakeRegistrar()

    registerOperations(registrar, createHandlers(store, fixedClock('2026-01-05T13:00:00Z'), unavailableCalendarFeed, ignoreTheme))
  })

  afterEach(() => {
    temp.dispose()
  })

  describe('create', () => {
    it('applies the app defaults and answers the days in calendar order', async () => {
      removeSeededProfile()

      await expect(
        invoke('profile:create', {
          // A set in the app request: the duplicate collapses and the order carries no meaning.
          workingDays: ['FRIDAY', 'MONDAY', 'FRIDAY'],
          workStartTime: '09:00:00',
          workEndTime: '17:00:00'
        })
      ).resolves.toEqual({ ok: true, data: PROFILE })

      // The column keeps the alphabetical CSV the app converter wrote, the response the calendar
      // order its use case sorted — one row, two orders, both on purpose.
      expect(store.profile.find()).toEqual({
        id: 1,
        workingDays: 'FRIDAY,MONDAY',
        workStartTime: '09:00:00',
        workEndTime: '17:00:00',
        hourlyRate: '1.00',
        standbyWeekdaySaturdayPct: '0.06700',
        standbySundayHolidayPct: '0.08400',
        calendarFeedUrl: null,
        createdAt: STAMP
      })
    })

    it('rounds the decimals to the scale the columns keep', async () => {
      removeSeededProfile()

      await expect(
        invoke('profile:create', {
          workingDays: ['MONDAY'],
          workStartTime: '08:30:00',
          workEndTime: '16:45:00',
          hourlyRate: '42.567',
          standbyWeekdaySaturdayPercentage: '0.0666666',
          standbyWeekdaySundayHolidayPercentage: '0.09'
        })
      ).resolves.toMatchObject({
        ok: true,
        data: {
          hourlyRate: '42.57',
          standbyWeekdaySaturdayPercentage: '0.06667',
          standbyWeekdaySundayHolidayPercentage: '0.09000'
        }
      })
    })

    it('refuses a second profile, because the app has one engineer', async () => {
      await expect(
        invoke('profile:create', {
          workingDays: ['MONDAY'],
          workStartTime: '09:00:00',
          workEndTime: '17:00:00'
        })
      ).resolves.toEqual({
        ok: false,
        error: {
          code: 'PROFILE_ALREADY_EXISTS',
          message: 'An engineer profile already exists'
        }
      })
    })

    it('refuses an empty working-day set, naming the field a form has to fix', async () => {
      await expect(
        invoke('profile:create', { workingDays: [], workStartTime: '09:00:00', workEndTime: '17:00:00' })
      ).resolves.toEqual({
        ok: false,
        error: {
          code: 'INVALID_PROFILE',
          message: 'At least one working day must be specified',
          details: [
            { field: 'workingDays', message: 'At least one working day must be specified' }
          ]
        }
      })
    })

    it('refuses a work window that does not advance', async () => {
      await expect(
        invoke('profile:create', {
          workingDays: ['MONDAY'],
          workStartTime: '17:00:00',
          workEndTime: '09:00:00'
        })
      ).resolves.toEqual({
        ok: false,
        error: {
          code: 'INVALID_PROFILE',
          message: 'workEndTime must be after workStartTime',
          details: [{ field: 'workEndTime', message: 'workEndTime must be after workStartTime' }]
        }
      })
    })

    it('refuses an hourly rate that is not greater than one', async () => {
      await expect(
        invoke('profile:create', {
          workingDays: ['MONDAY'],
          workStartTime: '09:00:00',
          workEndTime: '17:00:00',
          hourlyRate: '1.00'
        })
      ).resolves.toEqual({
        ok: false,
        error: {
          code: 'INVALID_HOURLY_RATE',
          message: 'Hourly rate must be greater than 1',
          details: [{ field: 'hourlyRate', message: 'Hourly rate must be greater than 1' }]
        }
      })
    })

    it('refuses a standby percentage below the app floor, naming both the field and its message', async () => {
      await expect(
        invoke('profile:create', {
          workingDays: ['MONDAY'],
          workStartTime: '09:00:00',
          workEndTime: '17:00:00',
          standbyWeekdaySundayHolidayPercentage: '0.00090'
        })
      ).resolves.toEqual({
        ok: false,
        error: {
          code: 'INVALID_STANDBY_PERCENTAGE',
          message: 'standbyWeekdaySundayHolidayPercentage must be at least 0.001 when provided',
          details: [
            {
              field: 'standbyWeekdaySundayHolidayPercentage',
              message: 'standbyWeekdaySundayHolidayPercentage must be at least 0.001 when provided'
            }
          ]
        }
      })
    })

    it('refuses a calendar feed outside the incident.io host and stores the trimmed one', async () => {
      await expect(
        invoke('profile:create', {
          workingDays: ['MONDAY'],
          workStartTime: '09:00:00',
          workEndTime: '17:00:00',
          calendarFeedUrl: 'https://calendar.google.com/feed.ics'
        })
      ).resolves.toEqual({
        ok: false,
        error: {
          code: 'INVALID_CALENDAR_FEED_URL',
          message: 'Calendar feed URL host must be app.incident.io',
          details: [
            {
              field: 'calendarFeedUrl',
              message: 'Calendar feed URL host must be app.incident.io'
            }
          ]
        }
      })

      removeSeededProfile()

      await expect(
        invoke('profile:create', {
          workingDays: ['MONDAY'],
          workStartTime: '09:00:00',
          workEndTime: '17:00:00',
          calendarFeedUrl: '  https://app.incident.io/feed/abc.ics  '
        })
      ).resolves.toMatchObject({
        ok: true,
        data: { calendarFeedUrl: 'https://app.incident.io/feed/abc.ics' }
      })
    })
  })

  describe('get', () => {
    it('answers the seeded profile in calendar order, not the column’s alphabetical order', async () => {
      await expect(invoke('profile:get')).resolves.toEqual({
        ok: true,
        data: {
          id: 1,
          workingDays: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'],
          workStartTime: '09:00:00',
          workEndTime: '17:00:00',
          hourlyRate: '1.00',
          standbyWeekdaySaturdayPercentage: '0.06700',
          standbyWeekdaySundayHolidayPercentage: '0.08400',
          calendarFeedUrl: null
        }
      })
    })

    it('reports the documented PROFILE_MISSING code rather than crashing', async () => {
      removeSeededProfile()

      await expect(invoke('profile:get')).resolves.toEqual({
        ok: false,
        error: { code: 'PROFILE_MISSING', message: 'No engineer profile found to delete' }
      })
    })
  })

  describe('update', () => {
    it('writes the values it is given and answers the days in calendar order', async () => {
      await expect(
        invoke('profile:update', {
          workingDays: ['SUNDAY', 'MONDAY', 'SUNDAY'],
          workStartTime: '07:00:00',
          workEndTime: '19:00:00',
          hourlyRate: '15.50',
          standbyWeekdaySaturdayPercentage: '0.07100',
          standbyWeekdaySundayHolidayPercentage: '0.08900',
          calendarFeedUrl: 'https://app.incident.io/feed/rotation.ics'
        })
      ).resolves.toEqual({
        ok: true,
        data: {
          id: 1,
          workingDays: ['MONDAY', 'SUNDAY'],
          workStartTime: '07:00:00',
          workEndTime: '19:00:00',
          hourlyRate: '15.50',
          standbyWeekdaySaturdayPercentage: '0.07100',
          standbyWeekdaySundayHolidayPercentage: '0.08900',
          calendarFeedUrl: 'https://app.incident.io/feed/rotation.ics'
        }
      })
    })

    it('keeps the rate, the percentages and the feed a request omits', async () => {
      store.profile.update(1, {
        workingDays: 'MONDAY',
        workStartTime: '09:00:00',
        workEndTime: '17:00:00',
        hourlyRate: '50.00',
        standbyWeekdaySaturdayPct: '0.07000',
        standbySundayHolidayPct: '0.09000',
        calendarFeedUrl: 'https://app.incident.io/feed/kept.ics'
      })

      await expect(
        invoke('profile:update', {
          workingDays: ['MONDAY'],
          workStartTime: '09:00:00',
          workEndTime: '17:00:00'
        })
      ).resolves.toMatchObject({
        ok: true,
        data: {
          hourlyRate: '50.00',
          standbyWeekdaySaturdayPercentage: '0.07000',
          standbyWeekdaySundayHolidayPercentage: '0.09000',
          calendarFeedUrl: 'https://app.incident.io/feed/kept.ics'
        }
      })
    })

    it('clears the feed URL when the request sends a blank one', async () => {
      store.profile.update(1, {
        workingDays: 'MONDAY',
        workStartTime: '09:00:00',
        workEndTime: '17:00:00',
        hourlyRate: '50.00',
        standbyWeekdaySaturdayPct: '0.07000',
        standbySundayHolidayPct: '0.09000',
        calendarFeedUrl: 'https://app.incident.io/feed/kept.ics'
      })

      await expect(
        invoke('profile:update', {
          workingDays: ['MONDAY'],
          workStartTime: '09:00:00',
          workEndTime: '17:00:00',
          calendarFeedUrl: '   '
        })
      ).resolves.toMatchObject({ ok: true, data: { calendarFeedUrl: null } })
    })

    it('refuses an invalid field before it looks for the row', async () => {
      // app validated the request, then looked the profile up: an invalid payload on an empty
      // store answers the field, not PROFILE_MISSING.
      removeSeededProfile()

      await expect(
        invoke('profile:update', { workingDays: [], workStartTime: '09:00:00', workEndTime: '17:00:00' })
      ).resolves.toEqual({
        ok: false,
        error: {
          code: 'INVALID_PROFILE',
          message: 'At least one working day must be specified',
          details: [
            { field: 'workingDays', message: 'At least one working day must be specified' }
          ]
        }
      })
    })

    it('reports PROFILE_MISSING when there is no row to write', async () => {
      removeSeededProfile()

      await expect(
        invoke('profile:update', {
          workingDays: ['MONDAY'],
          workStartTime: '09:00:00',
          workEndTime: '17:00:00'
        })
      ).resolves.toEqual({
        ok: false,
        error: { code: 'PROFILE_MISSING', message: 'No engineer profile found to delete' }
      })
    })
  })

  describe('delete', () => {
    it('removes the row and answers nothing, the way a delete does', async () => {
      await expect(invoke('profile:delete')).resolves.toEqual({ ok: true, data: undefined })
      expect(store.profile.find()).toBeUndefined()
    })

    it('reports PROFILE_MISSING when there is nothing to delete', async () => {
      removeSeededProfile()

      await expect(invoke('profile:delete')).resolves.toEqual({
        ok: false,
        error: { code: 'PROFILE_MISSING', message: 'No engineer profile found to delete' }
      })
    })
  })

  it('carries the four operations from the store to the preload bridge in one call each', async () => {
    // The chain the window uses, minus Electron: the real bridge over the real registry over a real
    // database file, with both schemas parsing in between.
    const bridge = createBridge((channel, payload) => registrar.invoke(channel, payload), () => () => {})

    await expect(bridge.profile.get()).resolves.toMatchObject({ ok: true, data: { id: 1 } })

    await expect(
      bridge.profile.update({
        workingDays: ['THURSDAY'],
        workStartTime: '09:00:00',
        workEndTime: '17:00:00'
      })
    ).resolves.toMatchObject({ ok: true, data: { workingDays: ['THURSDAY'] } })

    await expect(bridge.profile.delete()).resolves.toEqual({ ok: true, data: undefined })

    await expect(
      bridge.profile.create({
        workingDays: ['SATURDAY'],
        workStartTime: '10:00:00',
        workEndTime: '18:00:00'
      })
    ).resolves.toMatchObject({ ok: true, data: { id: 1, workingDays: ['SATURDAY'] } })
  })
})
