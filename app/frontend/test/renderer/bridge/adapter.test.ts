import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  clockNow: vi.fn(),
  profileCreate: vi.fn(),
  profileGet: vi.fn(),
  profileUpdate: vi.fn(),
  profileDelete: vi.fn(),
  calendarFeedPreview: vi.fn(),
  calendarFeedSync: vi.fn(),
  calendarFeedLastRun: vi.fn(),
  setupStatus: vi.fn(),
  setupComplete: vi.fn(),
  setupReset: vi.fn(),
  themeGet: vi.fn(),
  themeSet: vi.fn(),
  updatesStatus: vi.fn(),
  updatesCheck: vi.fn(),
  updatesApply: vi.fn(),
  updatesSetAutomatic: vi.fn(),
  sidebarSet: vi.fn(),
  externalOpen: vi.fn(),
  clipboardWriteText: vi.fn(),
  ratesList: vi.fn(),
  ratesCreate: vi.fn(),
  ratesUpdate: vi.fn(),
  ratesDelete: vi.fn(),
  holidaysGet: vi.fn(),
  holidaysReplace: vi.fn(),
  incidentsLog: vi.fn(),
  incidentsList: vi.fn(),
  incidentsGet: vi.fn(),
  incidentsCalculate: vi.fn(),
  incidentsUpdate: vi.fn(),
  incidentsDelete: vi.fn(),
  periodsList: vi.fn(),
  periodsGet: vi.fn(),
  periodsCreate: vi.fn(),
  periodsUpdate: vi.fn(),
  periodsDelete: vi.fn(),
  periodsCalculate: vi.fn(),
  periodsGetEarnings: vi.fn(),
  periodsGetReport: vi.fn(),
  on: vi.fn()
}))

vi.mock('@wailsio/runtime', () => ({
  Call: { ByID: vi.fn() },
  Create: { Events: {} },
  CancellablePromise: Promise,
  Events: { On: mocks.on }
}))

vi.mock(
  '../../../bindings/github.com/marcelorodrigo/duty-tracker/app/internal/ipc/index.js',
  () => ({
    ClockService: { Now: mocks.clockNow },
    ProfileService: {
      Create: mocks.profileCreate,
      Get: mocks.profileGet,
      Update: mocks.profileUpdate,
      Delete: mocks.profileDelete
    },
    CalendarFeedService: {
      Preview: mocks.calendarFeedPreview,
      Sync: mocks.calendarFeedSync,
      LastRun: mocks.calendarFeedLastRun
    },
    SetupService: {
      Status: mocks.setupStatus,
      Complete: mocks.setupComplete,
      Reset: mocks.setupReset
    },
    ThemeService: { Get: mocks.themeGet, Set: mocks.themeSet },
    UpdatesService: {
      Status: mocks.updatesStatus,
      Check: mocks.updatesCheck,
      Apply: mocks.updatesApply,
      SetAutomatic: mocks.updatesSetAutomatic
    },
    SidebarService: { Set: mocks.sidebarSet },
    CompensationRateService: {
      List: mocks.ratesList,
      Create: mocks.ratesCreate,
      Update: mocks.ratesUpdate,
      Delete: mocks.ratesDelete
    },
    HolidayService: {
      GetHolidays: mocks.holidaysGet,
      ReplaceHolidays: mocks.holidaysReplace
    },
    IncidentService: {
      Log: mocks.incidentsLog,
      List: mocks.incidentsList,
      Get: mocks.incidentsGet,
      Calculate: mocks.incidentsCalculate,
      Update: mocks.incidentsUpdate,
      Delete: mocks.incidentsDelete
    },
    OnCallPeriodService: {
      List: mocks.periodsList,
      Get: mocks.periodsGet,
      Create: mocks.periodsCreate,
      Update: mocks.periodsUpdate,
      Delete: mocks.periodsDelete
    },
    OnCallPeriodCalculationService: {
      Calculate: mocks.periodsCalculate,
      GetEarnings: mocks.periodsGetEarnings,
      GetReport: mocks.periodsGetReport
    }
  })
)

vi.mock(
  '../../../bindings/github.com/marcelorodrigo/duty-tracker/app/internal/desktop/index.js',
  () => ({
    ExternalService: { Open: mocks.externalOpen },
    ClipboardService: { WriteText: mocks.clipboardWriteText }
  })
)

const { createWailsBridge, installBridge } = await import('~/bridge')

const INTERNAL_ENVELOPE = {
  ok: false,
  error: { code: 'INTERNAL', message: 'The operation failed unexpectedly.' }
}

const PROFILE = {
  id: 1,
  workingDays: ['MONDAY'],
  workStartTime: '09:00:00',
  workEndTime: '17:00:00',
  hourlyRate: '1.00',
  standbyWeekdaySaturdayPercentage: '0.06700',
  standbyWeekdaySundayHolidayPercentage: '0.08400',
  calendarFeedUrl: null
}

function stubCommands() {
  const unsubscribe = vi.fn()
  let dispatch: ((event: { data: unknown }) => void) | undefined
  mocks.on.mockImplementation((_eventName: string, callback: (event: { data: unknown }) => void) => {
    dispatch = callback
    return unsubscribe
  })

  return {
    unsubscribe,
    dispatch(event: { data: unknown }) {
      if (dispatch === undefined) {
        throw new Error('Events.On was not called')
      }
      dispatch(event)
    }
  }
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) {
    mock.mockReset()
  }
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('the Wails bridge adapter', () => {
  it('exposes only the mapped namespaces and methods, frozen, with no generic invoke', () => {
    const bridge = createWailsBridge()

    expect(Object.keys(bridge).sort()).toEqual([
      'calendarFeed',
      'clipboard',
      'clock',
      'commands',
      'compensationRates',
      'external',
      'incidents',
      'onCallPeriods',
      'profile',
      'setup',
      'sidebar',
      'theme',
      'updates'
    ])
    expect(Object.keys(bridge.clock)).toEqual(['now'])
    expect(Object.keys(bridge.profile).sort()).toEqual(['create', 'delete', 'get', 'update'])
    expect(Object.keys(bridge.calendarFeed).sort()).toEqual(['lastRun', 'preview', 'sync'])
    expect(Object.keys(bridge.setup).sort()).toEqual(['complete', 'reset', 'status'])
    expect(Object.keys(bridge.theme).sort()).toEqual(['get', 'set'])
    expect(Object.keys(bridge.updates).sort()).toEqual([
      'apply',
      'check',
      'on',
      'setAutomatic',
      'status'
    ])
    expect(Object.keys(bridge.sidebar)).toEqual(['set'])
    expect(Object.keys(bridge.external)).toEqual(['open'])
    expect(Object.keys(bridge.clipboard)).toEqual(['writeText'])
    expect(Object.keys(bridge.compensationRates).sort()).toEqual([
      'create',
      'delete',
      'list',
      'update'
    ])
    expect(Object.keys(bridge.incidents).sort()).toEqual([
      'calculate',
      'delete',
      'get',
      'list',
      'log',
      'update'
    ])
    expect(Object.keys(bridge.onCallPeriods).sort()).toEqual([
      'calculate',
      'create',
      'delete',
      'get',
      'getEarnings',
      'getHolidays',
      'getReport',
      'list',
      'replaceHolidays',
      'update'
    ])
    expect(Object.keys(bridge.commands)).toEqual(['on'])
    expect(Object.keys(bridge)).not.toContain('invoke')
    expect(Object.isFrozen(bridge)).toBe(true)
    expect(Object.isFrozen(bridge.clock)).toBe(true)
    expect(Object.isFrozen(bridge.profile)).toBe(true)
    expect(Object.isFrozen(bridge.calendarFeed)).toBe(true)
    expect(Object.isFrozen(bridge.setup)).toBe(true)
    expect(Object.isFrozen(bridge.theme)).toBe(true)
    expect(Object.isFrozen(bridge.updates)).toBe(true)
    expect(Object.isFrozen(bridge.sidebar)).toBe(true)
    expect(Object.isFrozen(bridge.external)).toBe(true)
    expect(Object.isFrozen(bridge.clipboard)).toBe(true)
    expect(Object.isFrozen(bridge.compensationRates)).toBe(true)
    expect(Object.isFrozen(bridge.incidents)).toBe(true)
    expect(Object.isFrozen(bridge.onCallPeriods)).toBe(true)
    expect(Object.isFrozen(bridge.commands)).toBe(true)
  })

  it('maps a resolved binding call into the {ok,data} envelope', async () => {
    mocks.clockNow.mockResolvedValue({ now: '2026-01-05T00:30' })
    const bridge = createWailsBridge()

    await expect(bridge.clock.now()).resolves.toEqual({
      ok: true,
      data: { now: '2026-01-05T00:30' }
    })
    expect(mocks.clockNow).toHaveBeenCalledTimes(1)
  })

  it('subscribes to the typed app:update event through updates.on', () => {
    const unsubscribe = vi.fn()
    let dispatch: ((event: { data: unknown }) => void) | undefined
    mocks.on.mockImplementation((eventName: string, callback: (event: { data: unknown }) => void) => {
      expect(eventName).toBe('app:update')
      dispatch = callback
      return unsubscribe
    })
    const bridge = createWailsBridge()
    const listener = vi.fn()
    const stop = bridge.updates.on(listener)
    const status = {
      currentVersion: '1.0.0',
      state: 'ready',
      version: '1.2.0',
      notes: '',
      error: '',
      automatic: true,
      written: 0,
      total: 0
    }

    dispatch?.({ data: status })
    expect(listener).toHaveBeenCalledWith(status)
    stop()
    expect(unsubscribe).toHaveBeenCalledTimes(1)
  })

  it('maps update operations to their generated bindings', async () => {
    const status = {
      currentVersion: '1.0.0',
      state: 'idle',
      version: '',
      notes: '',
      error: '',
      automatic: true,
      written: 0,
      total: 0
    }
    mocks.updatesStatus.mockResolvedValue(status)
    mocks.updatesCheck.mockResolvedValue(undefined)
    mocks.updatesApply.mockResolvedValue(undefined)
    mocks.updatesSetAutomatic.mockResolvedValue({ automatic: false })
    const bridge = createWailsBridge()

    await expect(bridge.updates.status()).resolves.toEqual({ ok: true, data: status })
    await expect(bridge.updates.check()).resolves.toEqual({ ok: true, data: undefined })
    await expect(bridge.updates.apply()).resolves.toEqual({ ok: true, data: undefined })
    await expect(bridge.updates.setAutomatic({ automatic: false })).resolves.toEqual({
      ok: true,
      data: { automatic: false }
    })
    expect(mocks.updatesStatus).toHaveBeenCalledTimes(1)
    expect(mocks.updatesCheck).toHaveBeenCalledTimes(1)
    expect(mocks.updatesApply).toHaveBeenCalledTimes(1)
    expect(mocks.updatesSetAutomatic).toHaveBeenCalledWith({ automatic: false })
  })

  it('maps profile, setup, theme, sidebar, external and clipboard operations to their generated bindings', async () => {
    mocks.profileGet.mockResolvedValue(PROFILE)
    mocks.profileCreate.mockResolvedValue(PROFILE)
    mocks.profileUpdate.mockResolvedValue(PROFILE)
    mocks.profileDelete.mockResolvedValue(undefined)
    const preview = { upcoming: [], past: [] }
    const sync = { imported: 3, skipped: 1 }
    const lastRun = { ranAt: '', imported: 0, updated: 0, skipped: 0 }
    mocks.calendarFeedPreview.mockResolvedValue(preview)
    mocks.calendarFeedSync.mockResolvedValue(sync)
    mocks.calendarFeedLastRun.mockResolvedValue(lastRun)
    mocks.setupStatus.mockResolvedValue({ completed: true, completedAt: null })
    mocks.setupComplete.mockResolvedValue({ completed: true, completedAt: '2026-01-05T14:00' })
    mocks.setupReset.mockResolvedValue({ completed: false, completedAt: null })
    mocks.themeGet.mockResolvedValue({ preference: 'system' })
    mocks.themeSet.mockResolvedValue({ preference: 'dark' })
    mocks.sidebarSet.mockResolvedValue(undefined)
    mocks.externalOpen.mockResolvedValue(undefined)
    mocks.clipboardWriteText.mockResolvedValue(undefined)
    const bridge = createWailsBridge()
    const profileInput = { workingDays: ['MONDAY'], workStartTime: '09:00:00', workEndTime: '17:00:00' }

    await expect(bridge.profile.get()).resolves.toEqual({ ok: true, data: PROFILE })
    await expect(bridge.profile.create(profileInput)).resolves.toEqual({ ok: true, data: PROFILE })
    await expect(bridge.profile.update(profileInput)).resolves.toEqual({ ok: true, data: PROFILE })
    await expect(bridge.profile.delete()).resolves.toEqual({ ok: true, data: undefined })
    await expect(bridge.calendarFeed.preview()).resolves.toEqual({ ok: true, data: preview })
    await expect(bridge.calendarFeed.sync()).resolves.toEqual({ ok: true, data: sync })
    await expect(bridge.calendarFeed.lastRun()).resolves.toEqual({ ok: true, data: lastRun })
    await expect(bridge.setup.status()).resolves.toEqual({
      ok: true,
      data: { completed: true, completedAt: null }
    })
    await expect(bridge.setup.complete()).resolves.toEqual({
      ok: true,
      data: { completed: true, completedAt: '2026-01-05T14:00' }
    })
    await expect(bridge.setup.reset()).resolves.toEqual({
      ok: true,
      data: { completed: false, completedAt: null }
    })
    await expect(bridge.theme.get()).resolves.toEqual({
      ok: true,
      data: { preference: 'system' }
    })
    await expect(bridge.theme.set({ preference: 'dark' })).resolves.toEqual({
      ok: true,
      data: { preference: 'dark' }
    })
    await expect(bridge.sidebar.set({ open: true })).resolves.toEqual({
      ok: true,
      data: undefined
    })
    await expect(bridge.external.open({ url: 'https://example.com/' })).resolves.toEqual({
      ok: true,
      data: undefined
    })
    await expect(bridge.clipboard.writeText({ text: '{"standbyLines":[]}' })).resolves.toEqual({
      ok: true,
      data: undefined
    })

    expect(mocks.profileGet).toHaveBeenCalledTimes(1)
    expect(mocks.profileCreate).toHaveBeenCalledWith(profileInput)
    expect(mocks.profileUpdate).toHaveBeenCalledWith(profileInput)
    expect(mocks.profileDelete).toHaveBeenCalledTimes(1)
    expect(mocks.calendarFeedPreview).toHaveBeenCalledTimes(1)
    expect(mocks.calendarFeedSync).toHaveBeenCalledTimes(1)
    expect(mocks.calendarFeedLastRun).toHaveBeenCalledTimes(1)
    expect(mocks.setupStatus).toHaveBeenCalledTimes(1)
    expect(mocks.setupComplete).toHaveBeenCalledTimes(1)
    expect(mocks.setupReset).toHaveBeenCalledTimes(1)
    expect(mocks.themeGet).toHaveBeenCalledTimes(1)
    expect(mocks.themeSet).toHaveBeenCalledWith({ preference: 'dark' })
    expect(mocks.sidebarSet).toHaveBeenCalledWith({ open: true })
    expect(mocks.externalOpen).toHaveBeenCalledWith({ url: 'https://example.com/' })
    expect(mocks.clipboardWriteText).toHaveBeenCalledWith({ text: '{"standbyLines":[]}' })
  })

  it('maps compensation-rate and holiday operations to their generated bindings', async () => {
    const rate = {
      id: 4,
      rateCategory: 'OVERTIME_ALLOWANCE',
      overtimeDayType: 'WEEKDAY',
      label: 'Weekday 00:00-01:00',
      timeFrom: '00:00',
      timeTo: '01:00',
      percentage: '50.0000'
    }
    const page = { content: [rate], page: 0, size: 20, totalElements: 1, totalPages: 1 }
    const holidays = [{ date: '2025-12-02', name: 'Company day' }]
    mocks.ratesList.mockResolvedValue(page)
    mocks.ratesCreate.mockResolvedValue(rate)
    mocks.ratesUpdate.mockResolvedValue(rate)
    mocks.ratesDelete.mockResolvedValue(undefined)
    mocks.holidaysGet.mockResolvedValue(holidays)
    mocks.holidaysReplace.mockResolvedValue(holidays)
    const bridge = createWailsBridge()
    const query = { page: 0, size: 20 }
    const rateInput = {
      overtimeDayType: 'WEEKDAY',
      label: 'Weekday 22:30-22:45',
      timeFrom: '22:30',
      timeTo: '22:45',
      percentage: '62.5000'
    }
    const rateEdit = { id: 4, label: 'Edited', percentage: '62.5000' }
    const holidaySet = { id: 1, holidays }

    await expect(bridge.compensationRates.list(query)).resolves.toEqual({ ok: true, data: page })
    await expect(bridge.compensationRates.create(rateInput)).resolves.toEqual({
      ok: true,
      data: rate
    })
    await expect(bridge.compensationRates.update(rateEdit)).resolves.toEqual({
      ok: true,
      data: rate
    })
    await expect(bridge.compensationRates.delete({ id: 4 })).resolves.toEqual({
      ok: true,
      data: undefined
    })
    await expect(bridge.onCallPeriods.getHolidays({ id: 1 })).resolves.toEqual({
      ok: true,
      data: holidays
    })
    await expect(bridge.onCallPeriods.replaceHolidays(holidaySet)).resolves.toEqual({
      ok: true,
      data: holidays
    })

    expect(mocks.ratesList).toHaveBeenCalledWith(query)
    expect(mocks.ratesCreate).toHaveBeenCalledWith(rateInput)
    expect(mocks.ratesUpdate).toHaveBeenCalledWith(rateEdit)
    expect(mocks.ratesDelete).toHaveBeenCalledWith({ id: 4 })
    expect(mocks.holidaysGet).toHaveBeenCalledWith({ id: 1 })
    expect(mocks.holidaysReplace).toHaveBeenCalledWith(holidaySet)
  })

  it('maps incident CRUD and calculation operations to their generated bindings', async () => {
    const incident = {
      id: 1,
      onCallPeriodId: 1,
      name: 'INC-1981 Database failover',
      startDateTime: '2025-12-01T02:00:00',
      endDateTime: '2025-12-01T04:00:00',
      createdAt: '2026-01-05T14:00:00'
    }
    const page = { content: [incident], page: 0, size: 20, totalElements: 1, totalPages: 1 }
    const overtime = {
      incidentId: 1,
      hoursSummary: '1h overtime + 1h 50% allowance',
      entries: [
        {
          incidentId: 1,
          overtimeHours: '1.0000',
          allowanceHours: null,
          allowancePercentage: null,
          date: '2025-12-01',
          timeFrom: '03:00:00',
          timeTo: '04:00:00',
          isAllowanceEntry: false
        },
        {
          incidentId: 1,
          overtimeHours: null,
          allowanceHours: '1.0000',
          allowancePercentage: '50.0000',
          date: '2025-12-01',
          timeFrom: '03:00:00',
          timeTo: '04:00:00',
          isAllowanceEntry: true
        }
      ]
    }
    mocks.incidentsLog.mockResolvedValue(incident)
    mocks.incidentsList.mockResolvedValue(page)
    mocks.incidentsGet.mockResolvedValue(incident)
    mocks.incidentsCalculate.mockResolvedValue(overtime)
    mocks.incidentsUpdate.mockResolvedValue(incident)
    mocks.incidentsDelete.mockResolvedValue(undefined)
    const bridge = createWailsBridge()
    const logRequest = {
      onCallPeriodId: 1,
      name: 'INC-1981 Database failover',
      startDateTime: '2025-12-01T02:00',
      endDateTime: '2025-12-01T04:00'
    }
    const query = { onCallPeriodId: 1, page: 0, size: 20 }
    const update = {
      id: 1,
      name: 'INC-1981 Database failover (escalated)',
      startDateTime: '2025-12-01T01:30',
      endDateTime: '2025-12-01T04:30'
    }

    await expect(bridge.incidents.log(logRequest)).resolves.toEqual({ ok: true, data: incident })
    await expect(bridge.incidents.list(query)).resolves.toEqual({ ok: true, data: page })
    await expect(bridge.incidents.get({ id: 1 })).resolves.toEqual({ ok: true, data: incident })
    await expect(bridge.incidents.calculate({ id: 1 })).resolves.toEqual({
      ok: true,
      data: overtime
    })
    await expect(bridge.incidents.update(update)).resolves.toEqual({ ok: true, data: incident })
    await expect(bridge.incidents.delete({ id: 1 })).resolves.toEqual({
      ok: true,
      data: undefined
    })

    expect(mocks.incidentsLog).toHaveBeenCalledWith(logRequest)
    expect(mocks.incidentsList).toHaveBeenCalledWith(query)
    expect(mocks.incidentsGet).toHaveBeenCalledWith({ id: 1 })
    expect(mocks.incidentsCalculate).toHaveBeenCalledWith({ id: 1 })
    expect(mocks.incidentsUpdate).toHaveBeenCalledWith(update)
    expect(mocks.incidentsDelete).toHaveBeenCalledWith({ id: 1 })
  })

  it('maps on-call period operations to their generated bindings', async () => {
    const period = {
      id: 1,
      startDateTime: '2025-12-01T14:00:00',
      endDateTime: '2025-12-08T14:00:00',
      holidays: [{ date: '2025-12-02', name: 'Company day' }],
      imported: false,
      createdAt: '2026-01-05T14:00:00'
    }
    const page = { content: [period], page: 0, size: 20, totalElements: 1, totalPages: 1 }
    const dayEntries = {
      periodId: 1,
      entries: [
        {
          date: '2025-12-07',
          dayLabel: 'Sunday',
          hours: '9.0000',
          rateType: 'SUNDAY_HOLIDAY',
          capped: false
        }
      ]
    }
    const earnings = {
      periodId: 1,
      periodStart: '2025-12-07T14:00:00',
      periodEnd: '2025-12-07T23:00:00',
      standbyLines: [
        {
          date: '2025-12-07',
          dayLabel: 'Sunday',
          compensationLabel: 'On-call Sunday / Holiday',
          hours: '9.0000',
          amount: '1.21',
          capped: false
        }
      ],
      incidentLines: [],
      grandTotal: '1.21'
    }
    const report = {
      periodId: 1,
      periodStart: '2025-12-07T14:00:00',
      periodEnd: '2025-12-07T23:00:00',
      incidentCount: 0,
      incidentIds: [],
      holidays: [],
      standbyLines: dayEntries.entries,
      overtimeLines: []
    }
    mocks.periodsList.mockResolvedValue(page)
    mocks.periodsGet.mockResolvedValue(period)
    mocks.periodsCreate.mockResolvedValue(period)
    mocks.periodsUpdate.mockResolvedValue(period)
    mocks.periodsDelete.mockResolvedValue(undefined)
    mocks.periodsCalculate.mockResolvedValue(dayEntries)
    mocks.periodsGetEarnings.mockResolvedValue(earnings)
    mocks.periodsGetReport.mockResolvedValue(report)
    const bridge = createWailsBridge()
    const query = { page: 0, size: 20 }
    const range = { startDateTime: '2025-12-01T14:00', endDateTime: '2025-12-08T14:00' }
    const update = { id: 1, ...range }

    await expect(bridge.onCallPeriods.list(query)).resolves.toEqual({ ok: true, data: page })
    await expect(bridge.onCallPeriods.get({ id: 1 })).resolves.toEqual({ ok: true, data: period })
    await expect(bridge.onCallPeriods.create(range)).resolves.toEqual({ ok: true, data: period })
    await expect(bridge.onCallPeriods.update(update)).resolves.toEqual({ ok: true, data: period })
    await expect(bridge.onCallPeriods.delete({ id: 1 })).resolves.toEqual({
      ok: true,
      data: undefined
    })
    await expect(bridge.onCallPeriods.calculate({ id: 1 })).resolves.toEqual({
      ok: true,
      data: dayEntries
    })
    await expect(bridge.onCallPeriods.getEarnings({ id: 1 })).resolves.toEqual({
      ok: true,
      data: earnings
    })
    await expect(bridge.onCallPeriods.getReport({ id: 1 })).resolves.toEqual({
      ok: true,
      data: report
    })

    expect(mocks.periodsList).toHaveBeenCalledWith(query)
    expect(mocks.periodsGet).toHaveBeenCalledWith({ id: 1 })
    expect(mocks.periodsCreate).toHaveBeenCalledWith(range)
    expect(mocks.periodsUpdate).toHaveBeenCalledWith(update)
    expect(mocks.periodsDelete).toHaveBeenCalledWith({ id: 1 })
    expect(mocks.periodsCalculate).toHaveBeenCalledWith({ id: 1 })
    expect(mocks.periodsGetEarnings).toHaveBeenCalledWith({ id: 1 })
    expect(mocks.periodsGetReport).toHaveBeenCalledWith({ id: 1 })
  })

  it('maps a profile refusal cause into {ok:false,error} with details', async () => {
    mocks.profileGet.mockRejectedValue({
      cause: {
        code: 'INVALID_PROFILE',
        message: 'At least one working day must be specified',
        details: [{ field: 'workingDays', message: 'At least one working day must be specified' }]
      }
    })
    const bridge = createWailsBridge()

    await expect(bridge.profile.get()).resolves.toEqual({
      ok: false,
      error: {
        code: 'INVALID_PROFILE',
        message: 'At least one working day must be specified',
        details: [{ field: 'workingDays', message: 'At least one working day must be specified' }]
      }
    })
  })

  it('decodes an object rejection cause into {ok:false,error} with details', async () => {
    mocks.clockNow.mockRejectedValue({
      cause: {
        code: 'VALIDATION_FAILED',
        message: 'The request did not pass validation.',
        details: [{ field: 'page', message: 'Page index must be zero or positive.' }]
      }
    })
    const bridge = createWailsBridge()

    await expect(bridge.clock.now()).resolves.toEqual({
      ok: false,
      error: {
        code: 'VALIDATION_FAILED',
        message: 'The request did not pass validation.',
        details: [{ field: 'page', message: 'Page index must be zero or positive.' }]
      }
    })
  })

  it('decodes an array rejection cause as Wails can deliver', async () => {
    mocks.clockNow.mockRejectedValue({
      cause: [{ code: 'PROFILE_MISSING', message: 'No engineer profile found to delete' }]
    })
    const bridge = createWailsBridge()

    await expect(bridge.clock.now()).resolves.toEqual({
      ok: false,
      error: { code: 'PROFILE_MISSING', message: 'No engineer profile found to delete' }
    })
  })

  it('maps an absent cause to a logged INTERNAL without leaking the raw error', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.clockNow.mockRejectedValue(new Error('SQLITE_ERROR /Users/me/app.db'))
    const bridge = createWailsBridge()

    const result = await bridge.clock.now()

    expect(result).toEqual(INTERNAL_ENVELOPE)
    expect(JSON.stringify(result)).not.toContain('SQLITE_ERROR')
    expect(JSON.stringify(result)).not.toContain('/Users/me')
    expect(log).toHaveBeenCalled()
  })

  it('maps an unknown code or malformed cause to a logged INTERNAL', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const bridge = createWailsBridge()

    mocks.clockNow.mockRejectedValue({ cause: { code: 'NOT_A_CODE', message: 'raw leak' } })
    await expect(bridge.clock.now()).resolves.toEqual(INTERNAL_ENVELOPE)

    mocks.clockNow.mockRejectedValue({
      cause: { code: 'PROFILE_MISSING', message: 'bad details', details: 'nope' }
    })
    await expect(bridge.clock.now()).resolves.toEqual(INTERNAL_ENVELOPE)

    mocks.clockNow.mockRejectedValue({ cause: [] })
    await expect(bridge.clock.now()).resolves.toEqual(INTERNAL_ENVELOPE)

    expect(log).toHaveBeenCalledTimes(3)
  })

  it('subscribes commands.on on the generated event constant and forwards payloads', () => {
    const { unsubscribe, dispatch } = stubCommands()
    const bridge = createWailsBridge()
    const listener = vi.fn()

    const stop = bridge.commands.on(listener)

    expect(mocks.on).toHaveBeenCalledWith('app:command', expect.any(Function))
    expect(stop).toBe(unsubscribe)

    dispatch({ data: { type: 'log-incident', periodId: 7 } })
    expect(listener).toHaveBeenCalledWith({ type: 'log-incident', periodId: 7 })
  })

  it('installs the frozen adapter as window.api', () => {
    const bridge = installBridge()

    expect(window.api).toBe(bridge)
    expect(Object.isFrozen(window.api)).toBe(true)
    expect(Object.keys(window.api)).not.toContain('invoke')
  })
})
