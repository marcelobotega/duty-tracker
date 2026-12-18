import { describe, expect, it } from 'vitest'
import type { Result } from '../../src/contract/result'
import {
  ApiError,
  call,
  fieldErrors,
  isApiError,
  isValidationFailure,
  messageForError,
  rethrowFieldFailure
} from '~/api'
import { reportFailure, reportSuccess } from '~/api/toast'
import { createToaster } from '~/toast'

function failure(error: {
  code: 'VALIDATION_FAILED' | 'PROFILE_MISSING'
  message: string
  details?: { field: string, message: string }[]
}): Result<never> {
  return { ok: false, error }
}

describe('the result envelope', () => {
  it('unwraps a success to its data', async () => {
    const answer = await call(async () => ({ ok: true, data: { value: 42 } }) as const)

    expect(answer).toEqual({ value: 42 })
  })

  it('turns a failure into a typed error that keeps the code, message and field details', async () => {
    const result = failure({
      code: 'VALIDATION_FAILED',
      message: 'The request could not be validated',
      details: [{ field: 'startDateTime', message: 'Expected a wall-clock YYYY-MM-DDTHH:MM' }]
    })

    const error = await call(async () => result).catch((caught: unknown) => caught)

    expect(isApiError(error)).toBe(true)
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).code).toBe('VALIDATION_FAILED')
    expect((error as ApiError).message).toBe('The request could not be validated')
    expect((error as ApiError).details).toEqual([
      { field: 'startDateTime', message: 'Expected a wall-clock YYYY-MM-DDTHH:MM' }
    ])
  })

  it('maps a validation failure’s details to the form fields that sent them', async () => {
    const error = await call(async () =>
      failure({
        code: 'VALIDATION_FAILED',
        message: 'The request could not be validated',
        details: [
          { field: 'hourlyRate', message: 'Expected an exact decimal, such as 1.00' },
          { field: 'workingDays.0', message: 'Invalid option' }
        ]
      })
    ).catch((caught: unknown) => caught)

    expect(fieldErrors(error)).toEqual({
      hourlyRate: 'Expected an exact decimal, such as 1.00',
      'workingDays.0': 'Invalid option'
    })
    expect(isValidationFailure(error)).toBe(true)
  })

  it('rethrows a validation failure so the form can show its field details', () => {
    const error = new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'The request could not be validated',
      details: [{ field: 'name', message: 'Required' }]
    })

    expect(() => rethrowFieldFailure(error)).toThrow(error)
  })

  it('rethrows a domain refusal that names the field it came from', () => {
    const error = new ApiError({
      code: 'HOLIDAY_DATE_OUT_OF_PERIOD',
      message: 'Holiday date must fall within the on-call period',
      details: [{ field: 'holidays.2.date', message: 'Holiday date must fall within the on-call period' }]
    })

    expect(() => rethrowFieldFailure(error)).toThrow(error)
  })

  it('does not rethrow a failure the mutation already reported as a toast', () => {
    const error = new ApiError({ code: 'PROFILE_MISSING', message: 'No profile' })

    expect(() => rethrowFieldFailure(error)).not.toThrow()
  })
})

describe('the typed error helpers', () => {
  it('treats a plain Error as neither an ApiError nor a field-error carrier', () => {
    const error = new Error('Somebody threw')

    expect(isApiError(error)).toBe(false)
    expect(fieldErrors(error)).toEqual({})
    expect(messageForError('not even an Error')).toBe('Please try again.')
  })

  it('keeps an ApiError without details as an empty field map', () => {
    const error = new ApiError({ code: 'INTERNAL', message: 'Boom' })

    expect(error.details).toEqual([])
    expect(fieldErrors(error)).toEqual({})
  })
})

describe('the envelope-to-toast mapping', () => {
  // Each test gets a queue of its own: the window's surface is shared, so a test that used it would
  // race every other one.
  it('leaves a validation failure to the form instead of toasting it', () => {
    const toast = createToaster()
    const error = new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'The request could not be validated',
      details: [{ field: 'name', message: 'Required' }]
    })

    reportFailure(error, 'Failed to save', toast)

    expect(toast.queue.toasts()).toHaveLength(0)
  })

  it('toasts every other failure with the envelope’s message', () => {
    const toast = createToaster()
    const error = new ApiError({
      code: 'PROFILE_MISSING',
      message: 'No engineer profile found to update'
    })

    reportFailure(error, 'Failed to save profile', toast)

    expect(toast.queue.toasts()).toEqual([
      expect.objectContaining({
        title: 'Failed to save profile',
        description: 'No engineer profile found to update',
        type: 'error'
      })
    ])
  })

  it('toasts an unexpected failure with its own message', () => {
    const toast = createToaster()

    reportFailure(new Error('Somebody threw'), 'Failed to save', toast)

    expect(toast.queue.toasts()).toEqual([
      expect.objectContaining({ description: 'Somebody threw' })
    ])
  })

  it('falls back when a failure carries no message at all', () => {
    const toast = createToaster()

    reportFailure(new Error('   '), 'Failed to save', toast)

    expect(toast.queue.toasts()).toEqual([
      expect.objectContaining({ description: 'Please try again.' })
    ])
  })

  it('confirms a landed write with a label rather than a failure', () => {
    const toast = createToaster()

    reportSuccess('Profile saved', toast)

    expect(toast.queue.toasts()).toEqual([
      expect.objectContaining({ title: 'Profile saved', type: 'success' })
    ])
  })
})
