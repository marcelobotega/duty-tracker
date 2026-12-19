import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Incident, IncidentList } from '../../src/contract/incident'
import type { EngineerProfileInput } from '../../src/contract/profile'
import { ApiError } from '~/api'
import { useCalendarFeed } from '~/composables/useCalendarFeed'
import { useCompensationRates } from '~/composables/useCompensationRates'
import { useEarnings } from '~/composables/useEarnings'
import { useHolidays } from '~/composables/useHolidays'
import { useIncidentOvertime } from '~/composables/useIncidentOvertime'
import { useIncidents } from '~/composables/useIncidents'
import { useInfiniteList } from '~/composables/useInfiniteList'
import { useOnCallPeriodReport } from '~/composables/useOnCallPeriodReport'
import { useProfile } from '~/composables/useProfile'
import { withComposable } from './support/composable'
import {
  CALENDAR_FEED,
  EARNINGS,
  HOLIDAYS,
  INCIDENT,
  INCIDENT_EDIT,
  INCIDENT_LOG,
  INCIDENT_OVERTIME,
  INCIDENT_PAGE,
  PERIOD,
  PROFILE,
  RATE_PAGE,
  RATES,
  REPORT
} from './support/data'
import { failure, installMockBridge, recording, success } from './support/mock-bridge'

enableAutoUnmount(afterEach)

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('useProfile', () => {
  const request: EngineerProfileInput = {
    workingDays: ['MONDAY'],
    workStartTime: '09:00:00',
    workEndTime: '17:00:00',
    hourlyRate: '55.00'
  }

  it('reads the profile and sends a save over the bridge', async () => {
    const update = recording(success(PROFILE))

    installMockBridge({
      'profile:get': () => success(PROFILE),
      'profile:update': update
    })

    const { result } = await withComposable(() => useProfile())

    expect(result.profile.value).toEqual(PROFILE)
    expect(result.pending.value).toBe(false)
    expect(result.error.value).toBeNull()

    await result.save(request)
    await flushPromises()

    expect(update).toHaveBeenCalledWith(request)
  })

  it('surfaces a failed read as the typed error', async () => {
    installMockBridge({
      'profile:get': () => failure('PROFILE_MISSING', 'No engineer profile found')
    })

    const { result } = await withComposable(() => useProfile())

    expect(result.error.value).toBeInstanceOf(ApiError)
    expect(result.error.value?.message).toBe('No engineer profile found')
  })

  it('rethrows a validation failure for the form that sent it', async () => {
    installMockBridge({
      'profile:get': () => success(PROFILE),
      'profile:update': () =>
        failure('VALIDATION_FAILED', 'The request could not be validated', [
          { field: 'hourlyRate', message: 'Expected an exact decimal, such as 1.00' }
        ])
    })

    const { result } = await withComposable(() => useProfile())

    await expect(result.save(request)).rejects.toBeInstanceOf(ApiError)
  })

  it('makes the calculations stale when the profile is saved', async () => {
    let overtime = 0
    let earnings = 0
    let report = 0

    installMockBridge({
      'profile:get': () => success(PROFILE),
      'profile:update': () => success(PROFILE),
      'incidents:calculate': () => {
        overtime++

        return success(INCIDENT_OVERTIME)
      },
      'onCallPeriods:getEarnings': () => {
        earnings++

        return success(EARNINGS)
      },
      'onCallPeriods:getReport': () => {
        report++

        return success(REPORT)
      }
    })

    // A window showing all three calculations while the profile is edited elsewhere.
    const { result } = await withComposable(() => ({
      profile: useProfile(),
      overtime: useIncidentOvertime(INCIDENT.id),
      earnings: useEarnings(PERIOD.id),
      report: useOnCallPeriodReport(PERIOD.id)
    }))

    await flushPromises()

    expect([overtime, earnings, report]).toEqual([1, 1, 1])

    // The work window and the working days are the profile's, so the three are priced again.
    await result.profile.save(request)
    await flushPromises()

    expect([overtime, earnings, report]).toEqual([2, 2, 2])
  })

  it('makes the calendar-feed preview stale when the profile is saved', async () => {
    let previews = 0

    installMockBridge({
      'profile:get': () => success(PROFILE),
      'profile:update': () => success(PROFILE),
      'calendarFeed:preview': () => {
        previews++

        return success(CALENDAR_FEED)
      }
    })

    // The preview reads the profile's URL, so a new URL is a new preview.
    const { result } = await withComposable(() => ({
      profile: useProfile(),
      feed: useCalendarFeed()
    }))

    await flushPromises()

    expect(previews).toBe(1)

    await result.profile.save(request)
    await flushPromises()

    expect(previews).toBe(2)
  })

  it('rethrows a domain refusal, which the mutation has already toasted', async () => {
    installMockBridge({
      'profile:get': () => success(PROFILE),
      'profile:update': () => failure('PROFILE_MISSING', 'No engineer profile found')
    })

    const { result } = await withComposable(() => useProfile())

    // The toast is how a person hears about it; the rejection is how the caller knows the profile was
    // not written. A resolved save would let the first-run wizard record a setup over a failed write.
    await expect(result.save(request)).rejects.toBeInstanceOf(ApiError)
  })
})

describe('useCompensationRates', () => {
  it('pivots the allowance table and updates one cell', async () => {
    const update = recording(success(RATES[0]!))

    installMockBridge({
      'compensationRates:list': () => success(RATE_PAGE),
      'compensationRates:update': update
    })

    const { result } = await withComposable(() => useCompensationRates())

    expect(result.data.value?.content).toHaveLength(RATES.length)
    expect(result.pivotRows.value.map((row) => row.slot)).toEqual(['18:00–20:00', '20:00–22:00'])
    expect(result.pivotRows.value[0]?.weekday?.percentage).toBe('50.0000')
    expect(result.pivotRows.value[0]?.saturday?.label).toBe('Saturday 50%')
    // The 22:00 row is an allowance slot with no day type at all, so it is not a cell the table can
    // put anywhere; a slot with only some day types stays a row (the screen's add form fills it).
    expect(result.pivotRows.value.some((row) => row.slot === '22:00–23:00')).toBe(false)

    await result.updateRate(11, '55.0000')
    await flushPromises()

    expect(update).toHaveBeenCalledWith({
      id: 11,
      label: 'Weekday 50%',
      percentage: '55.0000'
    })
  })

  it('refuses to report a save for a row that is not in the loaded page', async () => {
    const update = recording(success(RATES[0]!))

    installMockBridge({
      'compensationRates:list': () => success(RATE_PAGE),
      'compensationRates:update': update
    })

    const { result } = await withComposable(() => useCompensationRates())

    // Nothing is written, so the cell must not be told the save landed.
    await expect(result.updateRate(999, '99.0000')).rejects.toThrow(
      'The allowance table no longer holds that slot.'
    )
    expect(update).not.toHaveBeenCalled()
  })

  it('rethrows a validation failure for the cell that sent it', async () => {
    installMockBridge({
      'compensationRates:list': () => success(RATE_PAGE),
      'compensationRates:update': () =>
        failure('VALIDATION_FAILED', 'The request could not be validated', [
          { field: 'percentage', message: 'Expected an exact decimal, such as 1.00' }
        ])
    })

    const { result } = await withComposable(() => useCompensationRates())

    await expect(result.updateRate(11, '99.0000')).rejects.toBeInstanceOf(ApiError)
  })

  it('rethrows a domain refusal so the cell keeps what was typed', async () => {
    installMockBridge({
      'compensationRates:list': () => success(RATE_PAGE),
      'compensationRates:update': () =>
        failure('PROTECTED_COMPENSATION_RATE', 'This rate cannot be changed')
    })

    const { result } = await withComposable(() => useCompensationRates())

    // The refusal names no field, so no input can carry it — but a resolved save would close the
    // cell's input and drop the value it was showing, so the cell has to hear it as well.
    await expect(result.updateRate(11, '99.0000')).rejects.toThrow('This rate cannot be changed')
  })

  it('makes the calculations stale when a percentage is saved', async () => {
    let overtime = 0
    let earnings = 0
    let report = 0

    installMockBridge({
      'compensationRates:list': () => success(RATE_PAGE),
      'compensationRates:update': () => success(RATES[0]!),
      'incidents:calculate': () => {
        overtime++

        return success(INCIDENT_OVERTIME)
      },
      'onCallPeriods:getEarnings': () => {
        earnings++

        return success(EARNINGS)
      },
      'onCallPeriods:getReport': () => {
        report++

        return success(REPORT)
      }
    })

    // A window showing all three calculations while an allowance percentage is edited elsewhere.
    const { result } = await withComposable(() => ({
      rates: useCompensationRates(),
      overtime: useIncidentOvertime(INCIDENT.id),
      earnings: useEarnings(PERIOD.id),
      report: useOnCallPeriodReport(PERIOD.id)
    }))

    await flushPromises()

    expect([overtime, earnings, report]).toEqual([1, 1, 1])

    // The allowance percentages price the overtime hours, so the three are priced again.
    await result.rates.updateRate(11, '55.0000')
    await flushPromises()

    expect([overtime, earnings, report]).toEqual([2, 2, 2])
  })

  it('adds a slot through the create and re-reads the table', async () => {
    const create = recording(success(RATES[0]!))
    let reads = 0

    installMockBridge({
      'compensationRates:list': () => {
        reads++

        return success(RATE_PAGE)
      },
      'compensationRates:create': create
    })

    const { result } = await withComposable(() => useCompensationRates())

    await result.addRate({
      overtimeDayType: 'SATURDAY',
      label: 'Saturday 12:30-13:30',
      timeFrom: '12:30',
      timeTo: '13:30',
      percentage: '42.0000'
    })
    await flushPromises()

    expect(create).toHaveBeenCalledWith({
      overtimeDayType: 'SATURDAY',
      label: 'Saturday 12:30-13:30',
      timeFrom: '12:30',
      timeTo: '13:30',
      percentage: '42.0000'
    })
    // The create answers one row, not the page: the table is read again rather than patched.
    expect(reads).toBe(2)
  })

  it('rethrows the duplicate the unique index refuses for the add form', async () => {
    installMockBridge({
      'compensationRates:list': () => success(RATE_PAGE),
      'compensationRates:create': () =>
        failure(
          'DUPLICATE_COMPENSATION_RATE',
          'An OVERTIME_ALLOWANCE rate already exists for overtimeDayType=WEEKDAY timeFrom=18:00 timeTo=20:00'
        )
    })

    const { result } = await withComposable(() => useCompensationRates())

    // No field can carry it — the message names the slot — so the form prints it.
    await expect(
      result.addRate({
        overtimeDayType: 'WEEKDAY',
        label: 'Weekday 18:00-20:00',
        timeFrom: '18:00',
        timeTo: '20:00',
        percentage: '50.0000'
      })
    ).rejects.toBeInstanceOf(ApiError)
  })
})

describe('useCalendarFeed', () => {
  it('reads the preview and refreshes it', async () => {
    const preview = recording(success(CALENDAR_FEED))

    installMockBridge({
      'calendarFeed:preview': preview,
      'calendarFeed:sync': () => success({ imported: 0, skipped: 0 })
    })

    const { result } = await withComposable(() => useCalendarFeed())

    expect(result.preview.value).toEqual(CALENDAR_FEED)
    expect(result.pending.value).toBe(false)

    await result.refresh()
    await flushPromises()

    expect(preview).toHaveBeenCalledTimes(2)
  })

  it('surfaces a failed preview as the typed error', async () => {
    installMockBridge({
      'calendarFeed:preview': () => failure('CALENDAR_FEED_FETCH', 'The feed could not be fetched')
    })

    const { result } = await withComposable(() => useCalendarFeed())

    expect(result.error.value?.message).toBe('The feed could not be fetched')
  })

  it('does not call the bridge while disabled', async () => {
    const preview = recording(success(CALENDAR_FEED))

    installMockBridge({ 'calendarFeed:preview': preview })

    const { result } = await withComposable(() => useCalendarFeed({ enabled: false }))

    expect(result.preview.value).toBeUndefined()
    expect(result.pending.value).toBe(false)
    expect(preview).not.toHaveBeenCalled()
  })

  it('logs a picked event as an incident on the period it is given', async () => {
    const log = recording(success(INCIDENT))

    installMockBridge({
      'calendarFeed:preview': () => success(CALENDAR_FEED),
      'incidents:log': log
    })

    const { result } = await withComposable(() => useCalendarFeed({ onCallPeriodId: PERIOD.id }))

    await flushPromises()

    const event = CALENDAR_FEED.upcoming![0]!

    await result.logIncident(event)
    expect(log).toHaveBeenCalledWith({
      onCallPeriodId: PERIOD.id,
      name: event.summary,
      startDateTime: '2026-02-02T14:00',
      endDateTime: '2026-02-09T14:00'
    })
  })

  it('answers false when the incident operation refuses the event', async () => {
    installMockBridge({
      'calendarFeed:preview': () => success(CALENDAR_FEED),
      'incidents:log': () =>
        failure('INVALID_INCIDENT', 'Incident startDateTime must be within the on-call period')
    })

    const { result } = await withComposable(() => useCalendarFeed({ onCallPeriodId: PERIOD.id }))

    await flushPromises()

    // The mutation toasted the refusal; the event stays in the list and the row is not left spinning.
    await result.logIncident(CALENDAR_FEED.upcoming![0]!)
    expect(result.logging.value).toBe(false)
  })

  it('does not write an event when there is no period to log it against', async () => {
    const log = recording(success(INCIDENT))

    installMockBridge({
      'calendarFeed:preview': () => success(CALENDAR_FEED),
      'incidents:log': log
    })

    const { result } = await withComposable(() => useCalendarFeed({ onCallPeriodId: null }))

    await flushPromises()

    await result.logIncident(CALENDAR_FEED.upcoming![0]!)
    expect(log).not.toHaveBeenCalled()
  })
})

describe('period earnings and report composables', () => {
  it('reads the earnings of a period', async () => {
    installMockBridge({ 'onCallPeriods:getEarnings': () => success(EARNINGS) })

    const { result } = await withComposable(() => useEarnings(PERIOD.id))

    expect(result.earnings.value).toEqual(EARNINGS)
    expect(result.error.value).toBeNull()
  })

  it('reads the MyHR report of a period', async () => {
    installMockBridge({ 'onCallPeriods:getReport': () => success(REPORT) })

    const { result } = await withComposable(() => useOnCallPeriodReport(PERIOD.id))

    expect(result.report.value).toEqual(REPORT)
    expect(result.error.value).toBeNull()
  })

  it('surfaces a failed calculation', async () => {
    installMockBridge({
      'onCallPeriods:getEarnings': () => failure('ON_CALL_PERIOD_MISSING', 'Period not found')
    })

    const { result } = await withComposable(() => useEarnings(PERIOD.id))

    expect(result.error.value?.message).toBe('Period not found')
  })
})

describe('useHolidays', () => {
  it('reads and replaces the period’s holidays', async () => {
    const save = recording(success(HOLIDAYS))

    installMockBridge({
      'onCallPeriods:getHolidays': () => success(HOLIDAYS),
      'onCallPeriods:replaceHolidays': save
    })

    const { result } = await withComposable(() => useHolidays(PERIOD.id))

    expect(result.holidays.value).toEqual(HOLIDAYS)

    await result.saveHolidays(HOLIDAYS)
    await flushPromises()

    expect(save).toHaveBeenCalledWith({ id: PERIOD.id, holidays: HOLIDAYS })
  })

  it('rethrows a validation failure for the holiday rows', async () => {
    installMockBridge({
      'onCallPeriods:getHolidays': () => success(HOLIDAYS),
      'onCallPeriods:replaceHolidays': () =>
        failure('VALIDATION_FAILED', 'The request could not be validated', [
          { field: 'holidays.0.date', message: 'Expected YYYY-MM-DD' }
        ])
    })

    const { result } = await withComposable(() => useHolidays(PERIOD.id))

    await expect(result.saveHolidays(HOLIDAYS)).rejects.toBeInstanceOf(ApiError)
  })

  it('leaves a domain refusal to the toast the mutation raised', async () => {
    installMockBridge({
      'onCallPeriods:getHolidays': () => success(HOLIDAYS),
      'onCallPeriods:replaceHolidays': () =>
        failure('HOLIDAY_DATE_OUT_OF_PERIOD', 'A holiday falls outside the period')
    })

    const { result } = await withComposable(() => useHolidays(PERIOD.id))

    await expect(result.saveHolidays(HOLIDAYS)).resolves.toBeUndefined()
  })
})

describe('useIncidents', () => {
  function answerIncidents() {
    return {
      'incidents:list': () => success(INCIDENT_PAGE),
      'incidents:get': () => success(INCIDENT),
      'incidents:log': recording(success(INCIDENT)),
      'incidents:update': recording(success(INCIDENT)),
      'incidents:delete': recording(success(undefined))
    } as const
  }

  it('pages the incidents and drives the dialogs', async () => {
    const answers = answerIncidents()
    installMockBridge(answers)

    const { result } = await withComposable(() => useIncidents(PERIOD.id))

    expect(result.incidents.value).toEqual([INCIDENT])
    expect(result.pending.value).toBe(false)
    expect(result.hasMore.value).toBe(false)
    expect(await result.fetchById(INCIDENT.id)).toEqual(INCIDENT)

    result.openCreateDialog()
    expect(result.dialogOpen.value).toBe(true)
    expect(result.dialogMode.value).toBe('create')
    result.closeDialog()
    expect(result.dialogOpen.value).toBe(false)

    result.openEditDialog(INCIDENT)
    expect(result.dialogMode.value).toBe('edit')
    expect(result.editingIncident.value).toEqual(INCIDENT)
    result.closeDialog()
    expect(result.editingIncident.value).toBeNull()

    result.openDeleteModal(INCIDENT)
    expect(result.deleteModalOpen.value).toBe(true)
    expect(result.deletingIncident.value).toEqual(INCIDENT)
    result.closeDeleteModal()
    expect(result.deleteModalOpen.value).toBe(false)
  })

  it('logs, updates and deletes through the bridge', async () => {
    const answers = answerIncidents()
    installMockBridge(answers)

    const { result } = await withComposable(() => useIncidents(PERIOD.id))

    await result.create(INCIDENT_LOG)
    expect(answers['incidents:log']).toHaveBeenCalledWith(INCIDENT_LOG)

    await result.update(INCIDENT.id, INCIDENT_EDIT)
    expect(answers['incidents:update']).toHaveBeenCalledWith(INCIDENT_EDIT)

    await result.remove(INCIDENT.id)
    expect(answers['incidents:delete']).toHaveBeenCalledWith({ id: INCIDENT.id })
  })

  it('saves a log against the period it lists and an edit against the row it opened', async () => {
    const answers = answerIncidents()
    installMockBridge(answers)

    const { result } = await withComposable(() => useIncidents(PERIOD.id))
    const values = {
      name: INCIDENT_EDIT.name,
      startDateTime: INCIDENT_EDIT.startDateTime,
      endDateTime: INCIDENT_EDIT.endDateTime
    }

    // No dialog is open in edit mode, so the write is the log this list's period takes.
    await result.save(values)
    expect(answers['incidents:log']).toHaveBeenCalledWith({
      onCallPeriodId: PERIOD.id,
      ...values
    })

    result.openEditDialog(INCIDENT)
    await result.save(values)
    expect(answers['incidents:update']).toHaveBeenCalledWith({
      id: INCIDENT.id,
      ...values
    })
  })

  it('rethrows a validation failure for the incident form', async () => {
    installMockBridge({
      'incidents:list': () => success(INCIDENT_PAGE),
      'incidents:log': () =>
        failure('VALIDATION_FAILED', 'The request could not be validated', [
          { field: 'name', message: 'Required' }
        ])
    })

    const { result } = await withComposable(() => useIncidents(PERIOD.id))

    await expect(result.create(INCIDENT_LOG)).rejects.toBeInstanceOf(ApiError)
  })

  it('leaves a domain refusal to the toast the mutation raised', async () => {
    installMockBridge({
      'incidents:list': () => success(INCIDENT_PAGE),
      'incidents:log': () => failure('INCIDENT_DURING_WORKING_HOURS', 'No overtime outside working hours')
    })

    const { result } = await withComposable(() => useIncidents(PERIOD.id))

    await expect(result.create(INCIDENT_LOG)).resolves.toBeUndefined()
  })

  it('surfaces a failed page as the list error', async () => {
    installMockBridge({ 'incidents:list': () => failure('INTERNAL', 'The page could not be read') })

    const { result } = await withComposable(() => useIncidents(PERIOD.id))

    expect(result.error.value?.message).toBe('The page could not be read')
  })
})

describe('useInfiniteList', () => {
  it('waits for the queued refresh when a stale page is still in flight', async () => {
    let releaseFirst!: (page: IncidentList) => void
    const first = new Promise<IncidentList>((resolve) => {
      releaseFirst = resolve
    })
    const second: IncidentList = {
      ...INCIDENT_PAGE,
      content: [{ ...INCIDENT, id: 8, name: 'Second page' }]
    }
    let calls = 0

    const { result } = await withComposable(() =>
      useInfiniteList<Incident>({
        fetchPage: () => (calls++ === 0 ? first : Promise.resolve(second))
      })
    )

    expect(result.pending.value).toBe(true)

    result.reset()
    const queued = result.loadNext()
    let settled = false
    void queued.then(() => {
      settled = true
    })
    await flushPromises()
    expect(settled).toBe(false)

    releaseFirst(INCIDENT_PAGE)
    await flushPromises()

    expect(settled).toBe(true)
    expect(result.items.value.map((item) => item.id)).toEqual([8])
  })
})
