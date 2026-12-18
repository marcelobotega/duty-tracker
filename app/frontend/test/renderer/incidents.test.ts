import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '~/api'
import { useIncidentForm } from '~/composables/useIncidentForm'
import { useIncidentOvertime } from '~/composables/useIncidentOvertime'
import { withComposable } from './support/composable'
import { INCIDENT, INCIDENT_OVERTIME, PERIOD } from './support/data'
import { failure, installMockBridge, success } from './support/mock-bridge'

enableAutoUnmount(afterEach)

afterEach(() => {
  vi.unstubAllGlobals()
})

/**
 * The dialog's state and rules, without the modal: what the form decides before a payload leaves,
 * and what it does with the failure the operation answers with.
 */
async function mountForm(
  options: {
    incident?: typeof INCIDENT | null
    save?: (values: unknown) => Promise<void>
  } = {}
) {
  const save = vi.fn(async () => {})

  const host = await withComposable(() =>
    useIncidentForm({
      incident: options.incident ?? null,
      period: PERIOD,
      save: options.save ?? save
    })
  )

  return { ...host, save }
}

/** A window well inside the period and before the clock, so only the rule under test refuses it. */
function fillWindow(result: Awaited<ReturnType<typeof mountForm>>['result']): void {
  result.name.value = 'INC-1981 Database failover'
  result.startDateTime.value = '2026-01-07T02:00'
  result.endDateTime.value = '2026-01-07T04:00'
}

describe('useIncidentForm', () => {
  it('refuses a blank name without sending the payload', async () => {
    const { result, save } = await mountForm()

    fillWindow(result)
    result.name.value = '   '

    await result.submit()

    expect(result.fieldErrors.value).toEqual({ name: 'Enter the incident’s name.' })
    expect(save).not.toHaveBeenCalled()
  })

  it('marks both ends when the window is missing one', async () => {
    const { result, save } = await mountForm()

    result.name.value = 'INC-1981 Database failover'
    result.startDateTime.value = '2026-01-07T02:00'

    await result.submit()

    expect(result.fieldErrors.value).toEqual({
      endDateTime: 'Choose the end date and time.'
    })
    expect(save).not.toHaveBeenCalled()
  })

  it('refuses an end that does not come after the start', async () => {
    const { result, save } = await mountForm()

    result.name.value = 'INC-1981 Database failover'
    result.startDateTime.value = '2026-01-07T04:00'
    result.endDateTime.value = '2026-01-07T02:00'

    await result.submit()

    expect(result.fieldErrors.value).toEqual({ endDateTime: 'The end must be after the start.' })
    expect(save).not.toHaveBeenCalled()
  })

  it('refuses to submit while a date field holds text that cannot be read', async () => {
    const { result, save } = await mountForm()

    fillWindow(result)
    result.readable.value.start = false

    expect(result.startError.value).toBe('Enter a valid start date and time.')

    await result.submit()

    expect(result.fieldErrors.value).toEqual({
      startDateTime: 'Enter a valid start date and time.'
    })
    expect(save).not.toHaveBeenCalled()
  })

  it('refuses a window that leaves the on-call period on either side', async () => {
    const { result, save } = await mountForm()

    fillWindow(result)
    result.startDateTime.value = '2026-01-05T13:59'
    result.endDateTime.value = '2026-01-12T14:01'

    await result.submit()

    // The period's bounds are inclusive, so it is a minute past each end that is refused.
    expect(result.fieldErrors.value).toEqual({
      startDateTime: 'The start must stay inside the on-call period.',
      endDateTime: 'The end must stay inside the on-call period.'
    })
    expect(save).not.toHaveBeenCalled()

    // A window that touches both bounds is inside them, as the domain compares it.
    result.startDateTime.value = '2026-01-05T14:00'
    result.endDateTime.value = '2026-01-12T14:00'

    await result.submit()

    expect(result.fieldErrors.value).toEqual({})
    expect(save).toHaveBeenCalled()
  })

  it('accepts a window in the future, as long as it stays inside the period', async () => {
    const { result, save } = await mountForm()

    result.name.value = 'INC-1981 Database failover'
    result.startDateTime.value = '2026-01-11T02:00'
    result.endDateTime.value = '2026-01-11T04:00'

    await result.submit()

    expect(result.fieldErrors.value).toEqual({})
    expect(save).toHaveBeenCalledWith({
      name: 'INC-1981 Database failover',
      startDateTime: '2026-01-11T02:00',
      endDateTime: '2026-01-11T04:00'
    })
  })

  it('sends the store’s wall-clock text with the name trimmed', async () => {
    const { result, save } = await mountForm()

    result.name.value = '  INC-1981 Database failover  '
    result.startDateTime.value = '2026-01-07T02:00'
    result.endDateTime.value = '2026-01-07T04:00'

    await result.submit()

    expect(save).toHaveBeenCalledWith({
      name: 'INC-1981 Database failover',
      startDateTime: '2026-01-07T02:00',
      endDateTime: '2026-01-07T04:00'
    })
    expect(result.fieldErrors.value).toEqual({})
    expect(result.saving.value).toBe(false)
  })

  it('marks the field a refusal names, and leaves the rest to the toast', async () => {
    const refusal = new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'The request did not pass validation.',
      details: [{ field: 'name', message: 'Expected a name' }]
    })

    const withDetails = await mountForm({ save: () => Promise.reject(refusal) })

    fillWindow(withDetails.result)
    await withDetails.result.submit()

    expect(withDetails.result.fieldErrors.value).toEqual({ name: 'Expected a name' })

    const withoutDetails = await mountForm({
      save: () =>
        Promise.reject(
          new ApiError({ code: 'INVALID_INCIDENT', message: 'name is required' })
        )
    })

    fillWindow(withoutDetails.result)
    await withoutDetails.result.submit()

    // The refusal was toasted when the mutation settled, so the form only has to stay as it was.
    expect(withoutDetails.result.fieldErrors.value).toEqual({})
    expect(withoutDetails.result.saving.value).toBe(false)
  })

  it('starts an edit from the stored incident, at the minute the inputs bind', async () => {
    const { result } = await mountForm({ incident: INCIDENT })

    expect(result.name.value).toBe(INCIDENT.name)
    expect(result.startDateTime.value).toBe('2026-01-07T02:00')
    expect(result.endDateTime.value).toBe('2026-01-07T04:00')
  })
})

describe('useIncidentOvertime', () => {
  it('reads the calculated overtime lines of one incident', async () => {
    installMockBridge({ 'incidents:calculate': () => success(INCIDENT_OVERTIME) })

    const { result } = await withComposable(() => useIncidentOvertime(INCIDENT.id))

    await flushPromises()

    expect(result.overtime.value).toEqual(INCIDENT_OVERTIME)
    expect(result.pending.value).toBe(false)
    expect(result.error.value).toBeNull()
  })

  it('surfaces the working-hours refusal as the typed failure, not as an empty answer', async () => {
    installMockBridge({
      'incidents:calculate': () =>
        failure('INCIDENT_DURING_WORKING_HOURS', 'All hours fall within working hours')
    })

    const { result } = await withComposable(() => useIncidentOvertime(INCIDENT.id))

    await flushPromises()

    expect(result.overtime.value).toBeUndefined()
    expect(result.error.value).toBeInstanceOf(ApiError)
    expect(result.error.value?.message).toBe('All hours fall within working hours')
  })
})
