import { useQuery, type QueryCache } from '@pinia/colada'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '~/api'
import { usePeriodListRevision } from '~/composables/usePeriodListRevision'
import { nowQuery } from '~/queries/clock'
import { useSaveHolidays } from '~/queries/holidays'
import {
  fetchOnCallPeriodsPage,
  onCallPeriodQuery,
  useCreateOnCallPeriod,
  useDeleteOnCallPeriod,
  useUpdateOnCallPeriod
} from '~/queries/onCallPeriods'
import { QUERY_KEYS } from '~/queries/keys'
import { nextGeneration, reconcileWrite, settleGeneration } from '~/utils/mutationGuard'
import { withComposable } from './support/composable'
import { NOW, PERIOD, PERIOD_PAGE } from './support/data'
import { failure, installMockBridge, recording, success } from './support/mock-bridge'

enableAutoUnmount(afterEach)

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the period operations', () => {
  const createInput = {
    startDateTime: '2026-01-05T14:00',
    endDateTime: '2026-01-12T14:00'
  }

  it('reads one page of periods, passing the order the screen asked for', async () => {
    const list = recording(success(PERIOD_PAGE))

    installMockBridge({ 'onCallPeriods:list': list })

    await expect(fetchOnCallPeriodsPage(0, 20, 'startDateTime')).resolves.toEqual(PERIOD_PAGE)
    expect(list).toHaveBeenCalledWith({ page: 0, size: 20, sort: 'startDateTime' })
  })

  it('reads the business clock the screens label periods against', async () => {
    installMockBridge({ 'clock:now': () => success(NOW) })

    const { result } = await withComposable(() => useQuery(() => ({ ...nowQuery })))

    expect(result.data.value).toEqual(NOW)
  })

  it('creates a period through the bridge', async () => {
    const create = recording(success(PERIOD))
    installMockBridge({ 'onCallPeriods:create': create })

    const { result } = await withComposable(() => useCreateOnCallPeriod())

    await expect(result.mutateAsync(createInput)).resolves.toEqual(PERIOD)
    expect(create).toHaveBeenCalledWith(createInput)
  })

  it('updates a period through the bridge and signals the ledger', async () => {
    const update = recording(success(PERIOD))
    installMockBridge({ 'onCallPeriods:update': update })

    const { result } = await withComposable(() => useUpdateOnCallPeriod())
    const revision = usePeriodListRevision()
    const before = revision.value

    await expect(result.mutateAsync({ id: PERIOD.id, ...createInput })).resolves.toEqual(PERIOD)
    expect(update).toHaveBeenCalledWith({ id: PERIOD.id, ...createInput })
    expect(revision.value).toBe(before + 1)
  })

  it('deletes a period through the bridge', async () => {
    const remove = recording(success(undefined))
    installMockBridge({ 'onCallPeriods:delete': remove })

    const { result } = await withComposable(() => useDeleteOnCallPeriod())

    await expect(result.mutateAsync(PERIOD.id)).resolves.toBeUndefined()
    expect(remove).toHaveBeenCalledWith({ id: PERIOD.id })
  })

  it('rejects a create the contract refused', async () => {
    installMockBridge({
      'onCallPeriods:create': () =>
        failure('VALIDATION_FAILED', 'The request could not be validated', [
          { field: 'startDateTime', message: 'Expected a wall-clock YYYY-MM-DDTHH:MM' }
        ])
    })

    const { result } = await withComposable(() => useCreateOnCallPeriod())

    await expect(result.mutateAsync(createInput)).rejects.toBeInstanceOf(ApiError)
  })

  it('rejects an update the domain refused without signalling the ledger', async () => {
    installMockBridge({
      'onCallPeriods:update': () =>
        failure('ON_CALL_PERIOD_MISSING', 'On-call period not found')
    })

    const { result } = await withComposable(() => useUpdateOnCallPeriod())
    const revision = usePeriodListRevision()
    const before = revision.value

    await expect(
      result.mutateAsync({ id: PERIOD.id, ...createInput })
    ).rejects.toBeInstanceOf(ApiError)
    expect(revision.value).toBe(before)
  })

  it('signals the ledger when the holiday set lands, but not when it is refused', async () => {
    const revision = usePeriodListRevision()
    const before = revision.value
    const vars = { periodId: PERIOD.id, holidays: PERIOD.holidays ?? [] }

    installMockBridge({ 'onCallPeriods:replaceHolidays': () => success(PERIOD.holidays) })

    const { result } = await withComposable(() => useSaveHolidays())

    await expect(result.mutateAsync(vars)).resolves.toEqual(PERIOD.holidays)
    expect(revision.value).toBe(before + 1)

    installMockBridge({
      'onCallPeriods:replaceHolidays': () =>
        failure('HOLIDAY_DATE_OUT_OF_PERIOD', 'Holiday date must fall within the on-call period')
    })

    const refused = await withComposable(() => useSaveHolidays())
    const landed = revision.value

    await expect(refused.result.mutateAsync(vars)).rejects.toBeInstanceOf(ApiError)
    expect(revision.value).toBe(landed)
  })

  it('rejects a delete the domain refused', async () => {
    installMockBridge({
      'onCallPeriods:delete': () => failure('ON_CALL_PERIOD_MISSING', 'On-call period not found')
    })

    const { result } = await withComposable(() => useDeleteOnCallPeriod())

    await expect(result.mutateAsync(PERIOD.id)).rejects.toBeInstanceOf(ApiError)
  })
})

describe('query keys', () => {
  it('builds the tree the mutations and queries invalidate', () => {
    expect(QUERY_KEYS.profile.root()).toEqual(['profile'])
    expect(QUERY_KEYS.compensationRates.root()).toEqual(['compensationRates'])
    expect(QUERY_KEYS.calendarFeed.root()).toEqual(['calendarFeed'])
    expect(QUERY_KEYS.calendarFeed.preview()).toEqual(['calendarFeed', 'preview'])
    expect(QUERY_KEYS.calendarFeed.lastRun()).toEqual(['calendarFeed', 'lastRun'])
    expect(QUERY_KEYS.earnings.root()).toEqual(['earnings'])
    expect(QUERY_KEYS.earnings.byPeriod(3)).toEqual(['earnings', 3])
    expect(QUERY_KEYS.onCallPeriodReport.root()).toEqual(['onCallPeriodReport'])
    expect(QUERY_KEYS.onCallPeriodReport.byPeriod(3)).toEqual(['onCallPeriodReport', 3])
    expect(QUERY_KEYS.clock.root()).toEqual(['clock'])
    expect(QUERY_KEYS.onCallPeriods.root()).toEqual(['onCallPeriods'])
    expect(QUERY_KEYS.onCallPeriods.list()).toEqual(['onCallPeriods', 'list'])
    expect(QUERY_KEYS.onCallPeriods.byId(3)).toEqual(['onCallPeriods', 'byId', 3])
    expect(onCallPeriodQuery(3).key).toEqual(QUERY_KEYS.onCallPeriods.byId(3))
    expect(QUERY_KEYS.holidays.root()).toEqual(['holidays'])
    expect(QUERY_KEYS.holidays.byPeriod(3)).toEqual(['holidays', 3])
    expect(QUERY_KEYS.incidents.root()).toEqual(['incidents'])
    expect(QUERY_KEYS.incidents.byPeriod(3)).toEqual(['incidents', 'byPeriod', 3])
  })
})

describe('the optimistic-write guard', () => {
  function fakeCache() {
    const cache = { invalidateQueries: vi.fn(), setQueryData: vi.fn() }

    return { cache, queryCache: cache as unknown as QueryCache }
  }

  it('lets the newest write confirm the cache and refuses the older one', () => {
    const { cache, queryCache } = fakeCache()
    const key = ['guard', 'newest'] as const
    const older = nextGeneration(key)
    const newer = nextGeneration(key)

    // The newest write is the one whose value the cache shows.
    reconcileWrite(queryCache, key, newer, { confirmed: { value: 2 } })
    expect(cache.setQueryData).toHaveBeenLastCalledWith(key, { value: 2 })

    // The older write settles afterwards with the snapshot it captured before the newer edit; it
    // must not put that snapshot back over the newer value.
    reconcileWrite(queryCache, key, older, { previous: { value: 1 } })
    expect(cache.setQueryData).toHaveBeenCalledTimes(1)

    // The last request in flight refetches rather than trusting either optimistic value.
    reconcileWrite(queryCache, key, older)
    expect(cache.invalidateQueries).toHaveBeenCalledWith({ key, exact: true })
  })

  it('restores the previous value for the newest write when it is not the last', () => {
    const { cache, queryCache } = fakeCache()
    const key = ['guard', 'restore'] as const
    const older = nextGeneration(key)
    const newer = nextGeneration(key)

    reconcileWrite(queryCache, key, newer, { previous: { value: 1 } })
    expect(cache.setQueryData).toHaveBeenLastCalledWith(key, { value: 1 })
    expect(cache.invalidateQueries).not.toHaveBeenCalled()

    reconcileWrite(queryCache, key, older)
    expect(cache.invalidateQueries).toHaveBeenCalledWith({ key, exact: true })
  })

  it('does nothing without a generation', () => {
    const { cache, queryCache } = fakeCache()

    reconcileWrite(queryCache, ['guard', 'none'], undefined, { confirmed: { value: 1 } })

    expect(cache.setQueryData).not.toHaveBeenCalled()
    expect(cache.invalidateQueries).not.toHaveBeenCalled()
  })

  it('refetches the final write even when there is nothing to restore', () => {
    const { cache, queryCache } = fakeCache()
    const key = ['guard', 'final'] as const
    const generation = nextGeneration(key)

    reconcileWrite(queryCache, key, generation, { previous: null })

    expect(cache.setQueryData).not.toHaveBeenCalled()
    expect(cache.invalidateQueries).toHaveBeenCalledWith({ key, exact: true })
  })

  it('settles a generation that is not in flight as final', () => {
    const key = ['guard', 'unknown'] as const

    expect(settleGeneration(key, 1)).toBe(true)
  })

  it('keeps the active set until the last write settles', () => {
    const key = ['guard', 'pending'] as const
    const first = nextGeneration(key)
    const second = nextGeneration(key)

    expect(settleGeneration(key, first)).toBe(false)
    expect(settleGeneration(key, second)).toBe(true)
  })
})
