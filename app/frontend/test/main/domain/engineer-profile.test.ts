import { describe, expect, it } from 'vitest'
import { AppError } from '../../../src/contract/result'
import {
  DEFAULT_PROFILE_VALUES,
  resolveProfileValues,
  validateProfileInput,
  type ProfileInput
} from '../../../src/main/domain/engineer-profile'

const VALID: ProfileInput = {
  workingDays: ['MONDAY'],
  workStartTime: '09:00:00',
  workEndTime: '17:00:00'
}

/** Validates and resolves in one step, the way a use case does. */
function resolve(input: ProfileInput, existing?: Parameters<typeof resolveProfileValues>[1]) {
  return resolveProfileValues(validateProfileInput(input), existing)
}

/** The failure the rules raised, so a test can read its code, message and field. */
function refusal(input: ProfileInput): AppError {
  try {
    validateProfileInput(input)
  } catch (error) {
    if (error instanceof AppError) {
      return error
    }

    throw error
  }

  throw new Error(`${JSON.stringify(input)} was accepted, but the validator refused it`)
}

describe('the engineer profile rules', () => {
  it('applies the app defaults to a create that omits rate and percentages', () => {
    expect(resolve(VALID)).toEqual({
      ...DEFAULT_PROFILE_VALUES,
      workingDays: ['MONDAY'],
      workStartTime: '09:00:00',
      workEndTime: '17:00:00',
      calendarFeedUrl: null
    })
  })

  it('keeps the scale the columns keep: two decimals of money, five of a percentage', () => {
    // `DECIMAL(19,2)` and `NUMERIC(10,5)` rounded these on write in the database; a app that stored the
    // text verbatim would answer '42.567' and '0.0666666' here.
    expect(
      resolve({
        ...VALID,
        hourlyRate: '42.567',
        standbyWeekdaySaturdayPercentage: '0.0666666',
        standbyWeekdaySundayHolidayPercentage: '0.09'
      })
    ).toMatchObject({
      hourlyRate: '42.57',
      standbyWeekdaySaturdayPercentage: '0.06667',
      standbyWeekdaySundayHolidayPercentage: '0.09000'
    })
  })

  it('falls back to the existing row for each value an update omits, and keeps them at their scale', () => {
    const existing = resolve({
      ...VALID,
      hourlyRate: '50.00',
      standbyWeekdaySaturdayPercentage: '0.07000',
      standbyWeekdaySundayHolidayPercentage: '0.09000',
      calendarFeedUrl: 'https://app.incident.io/feed/kept.ics'
    })

    expect(resolve({ ...VALID, workingDays: ['TUESDAY'] }, existing)).toEqual({
      ...existing,
      workingDays: ['TUESDAY']
    })
  })

  it('trims a feed URL, clears a blank one, and keeps the stored one when the request omits it', () => {
    const existing = resolve({ ...VALID, calendarFeedUrl: 'https://app.incident.io/feed/kept.ics' })

    expect(resolve({ ...VALID, calendarFeedUrl: '  https://app.incident.io/feed/new.ics ' }).calendarFeedUrl).toBe(
      'https://app.incident.io/feed/new.ics'
    )
    expect(resolve({ ...VALID, calendarFeedUrl: '   ' }, existing).calendarFeedUrl).toBeNull()
    expect(resolve(VALID, existing).calendarFeedUrl).toBe('https://app.incident.io/feed/kept.ics')
  })

  it('reads the work window as times of day and refuses one that does not advance', () => {
    expect(resolve({ ...VALID, workStartTime: '09:00', workEndTime: '17:00' })).toMatchObject({
      workStartTime: '09:00:00',
      workEndTime: '17:00:00'
    })

    // A window that advances within the minute is legal; comparing only whole minutes would refuse
    // it.
    expect(resolve({ ...VALID, workStartTime: '09:00:00', workEndTime: '09:00:30' })).toMatchObject({
      workStartTime: '09:00:00',
      workEndTime: '09:00:30'
    })

    // 09:00 to 09:00 is not after, and 17:00 to 09:00 is not a night shift: app refused both.
    expect(refusal({ ...VALID, workEndTime: '09:00:00' }).message).toBe(
      'workEndTime must be after workStartTime'
    )
    expect(refusal({ ...VALID, workStartTime: '17:00:00', workEndTime: '09:00:00' }).message).toBe(
      'workEndTime must be after workStartTime'
    )
    expect(refusal({ ...VALID, workEndTime: null })).toMatchObject({
      code: 'INVALID_PROFILE',
      details: [{ field: 'workEndTime', message: 'workEndTime must be after workStartTime' }]
    })
  })

  it('reports the first fault in the validators’ order', () => {
    // Every field is wrong at once; only the order the validators run in can say which one a form
    // is told about, so this asserts the sequence rather than a set.
    const allWrong: ProfileInput = {
      workingDays: [],
      workStartTime: '17:00:00',
      workEndTime: '09:00:00',
      hourlyRate: '0.50',
      standbyWeekdaySaturdayPercentage: '0.0001',
      standbyWeekdaySundayHolidayPercentage: '0.0001',
      calendarFeedUrl: 'http://localhost/feed.ics'
    }
    const daysFixed: ProfileInput = { ...allWrong, workingDays: ['MONDAY'] }
    const windowFixed: ProfileInput = { ...daysFixed, workStartTime: '09:00:00', workEndTime: '17:00:00' }
    const rateFixed: ProfileInput = { ...windowFixed, hourlyRate: '2.00' }
    const percentagesFixed: ProfileInput = {
      ...rateFixed,
      standbyWeekdaySaturdayPercentage: '0.06700',
      standbyWeekdaySundayHolidayPercentage: '0.08400'
    }

    expect(refusal(allWrong)).toMatchObject({
      code: 'INVALID_PROFILE',
      details: [{ field: 'workingDays' }]
    })
    expect(refusal(daysFixed)).toMatchObject({
      code: 'INVALID_PROFILE',
      details: [{ field: 'workEndTime' }]
    })
    expect(refusal(windowFixed).code).toBe('INVALID_HOURLY_RATE')
    expect(refusal(rateFixed).code).toBe('INVALID_STANDBY_PERCENTAGE')
    expect(refusal(percentagesFixed).code).toBe('INVALID_CALENDAR_FEED_URL')
  })

  it('refuses a rate of one and a percentage under the floor, each naming its field', () => {
    expect(refusal({ ...VALID, hourlyRate: '1.00' })).toMatchObject({
      code: 'INVALID_HOURLY_RATE',
      message: 'Hourly rate must be greater than 1',
      details: [{ field: 'hourlyRate', message: 'Hourly rate must be greater than 1' }]
    })

    expect(refusal({ ...VALID, standbyWeekdaySaturdayPercentage: '0.0009' })).toMatchObject({
      code: 'INVALID_STANDBY_PERCENTAGE',
      message: 'standbyWeekdaySaturdayPercentage must be at least 0.001 when provided',
      details: [
        {
          field: 'standbyWeekdaySaturdayPercentage',
          message: 'standbyWeekdaySaturdayPercentage must be at least 0.001 when provided'
        }
      ]
    })

    // 0.001 itself is allowed: the lower-bound comparison is `< 0.001`, not `<=`.
    expect(resolve({ ...VALID, standbyWeekdaySaturdayPercentage: '0.001' }).standbyWeekdaySaturdayPercentage).toBe(
      '0.00100'
    )
  })
})
