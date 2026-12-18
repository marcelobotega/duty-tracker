import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { Holiday, OnCallPeriod } from '../../src/contract/on-call-period'
import { useOnCallPeriod } from '~/composables/useOnCallPeriod'
import { useOnCallPeriodDelete } from '~/composables/useOnCallPeriodDelete'
import { useOnCallPeriodForm } from '~/composables/useOnCallPeriodForm'
import { useOnCallPeriods } from '~/composables/useOnCallPeriods'
import { useNow } from '~/composables/useNow'
import { CLOCK_REFRESH_INTERVAL_MS } from '~/queries/clock'
import { appRoutes } from '~/router'
import { withComposable } from './support/composable'
import { HISTORY_PAGE, NOW, PAST_PERIOD, PERIOD, SCHEDULED_PERIOD } from './support/data'
import { failure, installMockBridge, recording, success, type BridgeHandler } from './support/mock-bridge'

enableAutoUnmount(afterEach)

afterEach(() => {
  vi.unstubAllGlobals()
})

/** A router, because the form navigates when its save lands. */
async function mountForm(mode: 'create' | 'edit', period?: OnCallPeriod) {
  const router = createRouter({ history: createMemoryHistory(), routes: appRoutes })

  await router.push(mode === 'create' ? '/' : `/oncall/${period?.id ?? 0}`)
  await router.isReady()

  const host = await withComposable(
    () => useOnCallPeriodForm({ mode, period: period ?? null }),
    [router]
  )

  return { ...host, router }
}

describe('useOnCallPeriods', () => {
  it('splits the pages into the current period and the ended ones', async () => {
    installMockBridge({
      'clock:now': () => success(NOW),
      'onCallPeriods:list': () => success(HISTORY_PAGE)
    })

    const { result } = await withComposable(() => useOnCallPeriods())

    expect(result.now.value).toBe(NOW.now)
    // The scheduled and the active period are both current; the ended one is not.
    expect(result.activePeriods.value.map((period) => period.id)).toEqual([3, 1])
    expect(result.pastPeriods.value.map((period) => period.id)).toEqual([2])
    // The one in progress wins over the one that has not started.
    expect(result.currentPeriod.value?.id).toBe(PERIOD.id)
  })

  it('walks the pages only for the destination that names one current period', async () => {
    const pages = [
      { ...HISTORY_PAGE, content: [SCHEDULED_PERIOD], totalElements: 3, totalPages: 2 },
      {
        ...HISTORY_PAGE,
        content: [PERIOD, PAST_PERIOD],
        page: 1,
        totalElements: 3,
        totalPages: 2
      }
    ]
    const list = vi.fn<BridgeHandler>((payload) => {
      const { page } = payload as { page: number }

      return success(pages[page] ?? pages[0]!)
    })

    installMockBridge({
      'clock:now': () => success(NOW),
      'onCallPeriods:list': list
    })

    // `Current` cannot answer "which period is current" from one page when future periods fill it,
    // so it keeps asking until an active or ended period decides the answer.
    const current = await withComposable(() => useOnCallPeriods({ findCurrent: true }))

    expect(current.result.currentPeriod.value?.id).toBe(PERIOD.id)
    expect(list.mock.calls).toHaveLength(2)

    list.mockClear()

    // The ledger reads a page and waits for the reader: it never walks the list on its own.
    const ledger = await withComposable(() => useOnCallPeriods())

    expect(list.mock.calls).toHaveLength(1)
    expect(ledger.result.periods.value.map((period) => period.id)).toEqual([SCHEDULED_PERIOD.id])
  })

  it('asks for the list again from the first page when the order changes', async () => {
    const list = recording(success(HISTORY_PAGE))

    installMockBridge({
      'clock:now': () => success(NOW),
      'onCallPeriods:list': list
    })

    const sort = ref<'newest' | 'oldest'>('newest')

    await withComposable(() => useOnCallPeriods({ sort }))

    expect(list.mock.calls[0]?.[0]).toMatchObject({ page: 0, sort: '-startDateTime' })

    sort.value = 'oldest'
    await flushPromises()

    expect(list.mock.calls.at(-1)?.[0]).toMatchObject({ page: 0, sort: 'startDateTime' })
  })

  it('labels nothing until the clock has answered', async () => {
    installMockBridge({
      'onCallPeriods:list': () => success(HISTORY_PAGE)
    })

    const { result } = await withComposable(() => useOnCallPeriods())

    expect(result.now.value).toBeNull()
    expect(result.activePeriods.value).toEqual([])
    expect(result.pastPeriods.value).toEqual([])
    expect(result.currentPeriod.value).toBeNull()
  })
})

describe('useNow', () => {
  it('re-reads the clock while the screen using it stays open', async () => {
    // Only the interval is faked: `flushPromises` still needs a real `setTimeout`.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })

    try {
      let clock = 0

      installMockBridge({
        'clock:now': () => {
          clock++

          return success(NOW)
        }
      })

      const { result } = await withComposable(() => useNow())

      expect(result.now.value).toBe(NOW.now)
      expect(clock).toBe(1)

      vi.advanceTimersByTime(CLOCK_REFRESH_INTERVAL_MS)
      await flushPromises()

      // A screen left open across a handover has to see the minute it is in now.
      expect(clock).toBe(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('exposes a clock that could not be read, and reads it again on request', async () => {
    let clock = 0

    installMockBridge({
      'clock:now': () => {
        clock++

        return failure('INTERNAL', 'The clock is unavailable')
      }
    })

    const { result } = await withComposable(() => useNow())

    expect(result.now.value).toBeNull()
    expect(result.error.value?.message).toBe('The clock is unavailable')

    await result.retry()

    expect(clock).toBe(2)
  })
})

describe('useOnCallPeriod', () => {
  it('reads one period with its holidays', async () => {
    installMockBridge({ 'onCallPeriods:get': () => success(PERIOD) })

    const { result } = await withComposable(() => useOnCallPeriod(PERIOD.id))

    expect(result.period.value).toEqual(PERIOD)
    expect(result.pending.value).toBe(false)
    expect(result.error.value).toBeNull()
  })

  it('surfaces a missing period as the typed error', async () => {
    installMockBridge({
      'onCallPeriods:get': () => failure('ON_CALL_PERIOD_MISSING', 'On-call period not found')
    })

    const { result } = await withComposable(() => useOnCallPeriod(99))

    expect(result.error.value?.message).toBe('On-call period not found')
  })
})

describe('useOnCallPeriodDelete', () => {
  it('deletes only after the confirmation, then hands the row to the caller', async () => {
    const remove = recording(success(undefined))
    const deleted: number[] = []

    installMockBridge({ 'onCallPeriods:delete': remove })

    const { result } = await withComposable(() =>
      useOnCallPeriodDelete({
        onDeleted: (period) => {
          deleted.push(period.id)
        }
      })
    )

    // Closing the modal is not a confirmation: nothing is deleted.
    result.request(PERIOD)
    expect(result.open.value).toBe(true)
    result.close()
    expect(result.open.value).toBe(false)
    await flushPromises()
    expect(remove).not.toHaveBeenCalled()

    result.request(PERIOD)
    await result.confirm()
    await flushPromises()

    expect(remove).toHaveBeenCalledWith({ id: PERIOD.id })
    expect(result.open.value).toBe(false)
    expect(deleted).toEqual([PERIOD.id])
  })

  it('keeps the modal open when the delete is refused', async () => {
    installMockBridge({
      'onCallPeriods:delete': () => failure('ON_CALL_PERIOD_MISSING', 'On-call period not found')
    })

    const { result } = await withComposable(() => useOnCallPeriodDelete())

    result.request(PERIOD)
    await result.confirm()
    await flushPromises()

    expect(result.open.value).toBe(true)
    expect(result.period.value).toEqual(PERIOD)
  })
})

describe('useOnCallPeriodForm', () => {
  it('creates the period, replaces its holidays, and opens the new period', async () => {
    const create = recording(success(PERIOD))
    const replace = recording(success([]))

    installMockBridge({
      'onCallPeriods:create': create,
      'onCallPeriods:replaceHolidays': replace
    })

    const { result, router } = await mountForm('create')

    result.startDateTime.value = '2026-02-02T14:00'
    result.endDateTime.value = '2026-02-09T14:00'
    result.newHolidayDate.value = '2026-02-04'
    result.newHolidayName.value = 'Company day'
    result.addHoliday()

    expect(result.holidays.value).toEqual([{ date: '2026-02-04', name: 'Company day' }])

    await result.save()
    await flushPromises()

    expect(create).toHaveBeenCalledWith({
      startDateTime: '2026-02-02T14:00',
      endDateTime: '2026-02-09T14:00'
    })
    expect(replace).toHaveBeenCalledWith({
      id: PERIOD.id,
      holidays: [{ date: '2026-02-04', name: 'Company day' }]
    })
    expect(router.currentRoute.value.path).toBe(`/oncall/${PERIOD.id}`)
  })

  it('marks both inputs when a range is missing, without calling the bridge', async () => {
    const create = recording(success(PERIOD))

    installMockBridge({ 'onCallPeriods:create': create })

    const { result } = await mountForm('create')

    await result.save()

    expect(result.fieldErrors.value).toEqual({
      startDateTime: 'Choose the start date and time.',
      endDateTime: 'Choose the end date and time.'
    })
    expect(create).not.toHaveBeenCalled()
  })

  it('marks the end when it does not come after the start', async () => {
    const create = recording(success(PERIOD))

    installMockBridge({ 'onCallPeriods:create': create })

    const { result } = await mountForm('create')

    result.startDateTime.value = '2026-02-09T14:00'
    result.endDateTime.value = '2026-02-02T14:00'

    await result.save()

    expect(result.fieldErrors.value).toEqual({ endDateTime: 'The end must be after the start.' })
    expect(create).not.toHaveBeenCalled()
  })

  it('does not save while a field typed invalid stays unreadable, though the model still holds the old value', async () => {
    const create = recording(success(PERIOD))

    installMockBridge({
      'onCallPeriods:create': create,
      'onCallPeriods:replaceHolidays': () => success([])
    })

    const { result } = await mountForm('create')

    result.startDateTime.value = '2026-02-02T14:00'
    result.endDateTime.value = '2026-02-09T14:00'
    // The picker holds `39/11/2026` on screen; the model still holds the old value.
    result.readable.value.start = false

    await result.save()

    expect(result.fieldErrors.value).toEqual({
      startDateTime: 'Enter a valid start date and time.'
    })
    expect(create).not.toHaveBeenCalled()

    result.readable.value.start = true

    await result.save()

    expect(create).toHaveBeenCalledTimes(1)
  })

  it('names the missing end when a save is pressed with either end missing', async () => {
    const create = recording(success(PERIOD))

    installMockBridge({ 'onCallPeriods:create': create })

    const { result } = await mountForm('create')

    result.startDateTime.value = '2026-02-02T14:00'

    await result.save()

    expect(result.fieldErrors.value).toEqual({
      endDateTime: 'Choose the end date and time.'
    })
    expect(create).not.toHaveBeenCalled()
  })

  it('refuses to add a holiday typed unreadable, without gating the period save on text never added', async () => {
    const create = recording(success(PERIOD))

    installMockBridge({
      'onCallPeriods:create': create,
      'onCallPeriods:replaceHolidays': () => success([])
    })

    const { result } = await mountForm('create')

    result.startDateTime.value = '2026-02-02T14:00'
    result.endDateTime.value = '2026-02-09T14:00'
    result.newHolidayDate.value = '2026-02-04'
    result.readable.value.holiday = false

    result.addHoliday()

    expect(result.customHolidayError.value).toBe('Enter a valid date.')
    expect(result.holidays.value).toEqual([])

    await result.save()

    expect(create).toHaveBeenCalled()
  })

  it('shows a VALIDATION_FAILED detail on the field the contract named', async () => {
    installMockBridge({
      'onCallPeriods:create': () =>
        failure('VALIDATION_FAILED', 'The request did not pass validation.', [
          { field: 'startDateTime', message: 'Expected a wall-clock YYYY-MM-DDTHH:MM' }
        ])
    })

    const { result } = await mountForm('create')

    result.startDateTime.value = '2026-02-02T14:00'
    result.endDateTime.value = '2026-02-09T14:00'

    await result.save()

    expect(result.fieldErrors.value).toEqual({
      startDateTime: 'Expected a wall-clock YYYY-MM-DDTHH:MM'
    })
  })

  it('shows a refused holiday on its row, and a retry replaces the set of the period it already created', async () => {
    const create = recording(success(PERIOD))
    const update = recording(success(PERIOD))
    // The set lands with the created period; the same holiday is refused once the shortened range no
    // longer covers it, and accepted again when that row is gone — which is what the operation does.
    let replacements = 0
    const replace = vi.fn<BridgeHandler>((payload) => {
      const { holidays } = payload as { holidays: Holiday[] }
      const stranded = holidays.some((holiday) => holiday.date === '2026-02-04')

      replacements++

      return stranded && replacements > 1
        ? failure('HOLIDAY_DATE_OUT_OF_PERIOD', 'Holiday date must fall within the on-call period', [
          { field: 'holidays.0.date', message: 'Holiday date must fall within the on-call period' }
        ])
        : success(holidays)
    })

    installMockBridge({
      'onCallPeriods:create': create,
      'onCallPeriods:update': update,
      'onCallPeriods:replaceHolidays': replace
    })

    const { result, router } = await mountForm('create')

    result.startDateTime.value = '2026-02-02T14:00'
    result.endDateTime.value = '2026-02-09T14:00'
    result.newHolidayDate.value = '2026-02-04'
    result.newHolidayName.value = 'Company day'
    result.addHoliday()

    // The first save lands: the period exists, holding a holiday the next range will exclude.
    await result.save()
    await flushPromises()

    expect(replace).toHaveBeenCalledTimes(1)
    expect(result.fieldErrors.value).toEqual({})

    // Shortening the period strands that holiday, and the operation refuses the set.
    result.endDateTime.value = '2026-02-03T14:00'

    await result.save()
    await flushPromises()

    expect(update).toHaveBeenCalledWith({
      id: PERIOD.id,
      startDateTime: '2026-02-02T14:00',
      endDateTime: '2026-02-03T14:00'
    })
    expect(result.fieldErrors.value).toEqual({
      'holidays.0.date': 'Holiday date must fall within the on-call period'
    })

    result.removeHoliday('2026-02-04')

    await result.save()
    await flushPromises()

    // The period exists now: fixing the rows must not create a second one, and the retry sends the
    // corrected set and opens the period it belongs to.
    expect(create).toHaveBeenCalledTimes(1)
    expect(replace).toHaveBeenLastCalledWith({ id: PERIOD.id, holidays: [] })
    expect(router.currentRoute.value.path).toBe(`/oncall/${PERIOD.id}`)
  })

  it('refuses a holiday date that is outside the range or already listed', async () => {
    installMockBridge({})

    const { result } = await mountForm('create')

    result.startDateTime.value = '2026-02-02T14:00'
    result.endDateTime.value = '2026-02-09T14:00'

    result.newHolidayDate.value = '2026-02-20'
    result.addHoliday()
    expect(result.customHolidayError.value).toBe(
      'The date must fall inside the on-call period.'
    )

    result.newHolidayDate.value = '2026-02-04'
    result.addHoliday()
    expect(result.customHolidayError.value).toBeNull()
    expect(result.holidays.value.map((holiday) => holiday.date)).toEqual(['2026-02-04'])

    result.newHolidayDate.value = '2026-02-04'
    result.addHoliday()
    expect(result.customHolidayError.value).toBe(
      'A holiday on this date is already in the list.'
    )
    expect(result.holidays.value).toHaveLength(1)
  })

  it('starts an edit from the stored range and holidays, and leaves the range alone when only the holidays change', async () => {
    const update = recording(success(PERIOD))
    const replace = recording(success([]))

    installMockBridge({
      'onCallPeriods:update': update,
      'onCallPeriods:replaceHolidays': replace
    })

    // A stored row keeps a sub-minute part the minute-precision inputs cannot show.
    const stored: OnCallPeriod = {
      ...PERIOD,
      startDateTime: '2026-01-05T14:00:37.527185',
      endDateTime: '2026-01-12T14:00:37.527185'
    }

    const { result } = await mountForm('edit', stored)

    expect(result.holidays.value).toEqual(stored.holidays)

    result.removeHoliday(stored.holidays[0]!.date)

    await result.save()
    await flushPromises()

    // The displayed range did not move, so the stored text is not rewritten: one update fewer, and
    // the fraction the inputs cannot show survives.
    expect(update).not.toHaveBeenCalled()
    expect(replace).toHaveBeenCalledWith({
      id: stored.id,
      holidays: [stored.holidays[1]]
    })

    // The rows are reactive where the form keeps them; the preload structured-clones the payload for
    // `ipcRenderer.invoke`, and a Proxy cannot be cloned. This is the assertion the window would fail
    // with "An object could not be cloned" while a mock bridge passed.
    const [payload] = replace.mock.calls[0] as [{ holidays: Holiday[] }]
    expect(() => structuredClone(payload)).not.toThrow()
  })

  it('sends the update when the range itself moves', async () => {
    const update = recording(success(PERIOD))

    installMockBridge({
      'onCallPeriods:update': update,
      'onCallPeriods:replaceHolidays': () => success(PERIOD.holidays)
    })

    const { result } = await mountForm('edit', PERIOD)

    result.endDateTime.value = '2026-01-13T14:00'

    await result.save()
    await flushPromises()

    expect(update).toHaveBeenCalledWith({
      id: PERIOD.id,
      startDateTime: '2026-01-05T14:00',
      endDateTime: '2026-01-13T14:00'
    })
  })

  it('clears the refused rows when a holiday is added, so no complaint names a shifted row', async () => {
    const replace = vi.fn<BridgeHandler>((payload) => {
      const { holidays } = payload as { holidays: Holiday[] }

      return holidays.some((holiday) => holiday.date === '2026-01-06')
        ? failure('HOLIDAY_DATE_OUT_OF_PERIOD', 'Holiday date must fall within the on-call period', [
          { field: 'holidays.0.date', message: 'Holiday date must fall within the on-call period' }
        ])
        : success([])
    })

    installMockBridge({ 'onCallPeriods:replaceHolidays': replace })

    const { result } = await mountForm('edit', PERIOD)

    await result.save()
    await flushPromises()

    expect(result.fieldErrors.value).toEqual({
      'holidays.0.date': 'Holiday date must fall within the on-call period'
    })

    result.newHolidayDate.value = '2026-01-08'
    result.addHoliday()

    expect(result.fieldErrors.value).toEqual({})
  })
})
