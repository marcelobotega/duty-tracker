import { describe, expect, it } from 'vitest'
import { ApiError } from '~/api'
import { overtimeRefusal } from '~/utils/overtime'

describe('overtimeRefusal', () => {
  it('explains an incident that falls entirely inside working hours', () => {
    const error = new ApiError({
      code: 'INCIDENT_DURING_WORKING_HOURS',
      message: 'All hours fall within working hours'
    })

    expect(overtimeRefusal(error)).toBe(
      'No overtime: every hour of this incident falls inside working hours.'
    )
  })

  it('leaves every other failure to the screen that reports it', () => {
    const error = new ApiError({ code: 'INCIDENT_MISSING', message: 'Incident not found: 9' })

    expect(overtimeRefusal(error)).toBeNull()
    expect(overtimeRefusal(new Error('boom'))).toBeNull()
    expect(overtimeRefusal(null)).toBeNull()
  })
})
