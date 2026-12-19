import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { OnCallPeriod } from '../../src/contract/on-call-period'
import type { WailsOperationName } from '~/bridge/operationNames'
import App from '~/App.vue'
import { appRoutes } from '~/router'
import { appPlugins } from './support/app'
import {
  EARNINGS,
  INCIDENT,
  INCIDENT_OVERTIME,
  INCIDENT_PAGE,
  NOW,
  PAST_PERIOD,
  PERIOD,
  REPORT,
  SCHEDULED_PERIOD
} from './support/data'
import {
  SET_UP,
  failure,
  installMockBridge,
  recording,
  success,
  type BridgeHandler
} from './support/mock-bridge'

/** A period with no incidents: what the screens that are not about incidents answer. */
const NO_INCIDENTS = {
  content: [],
  page: 0,
  size: 20,
  totalElements: 0,
  totalPages: 0
} as const

/** The bridge every screen of the workspace needs, with one answer per test overridden. */
function answers(
  period: OnCallPeriod = PERIOD,
  extra: Partial<Record<WailsOperationName, BridgeHandler>> = {}
) {
  return {
    'setup:status': () => SET_UP,
    'clock:now': () => success(NOW),
    'onCallPeriods:get': () => success(period),
    'incidents:list': () => success(NO_INCIDENTS),
    ...extra
  }
}

async function mountWorkspace(path = `/oncall/${PERIOD.id}`) {
  const router = createRouter({ history: createMemoryHistory(), routes: appRoutes })

  await router.push(path)
  await router.isReady()

  const wrapper = mount(App, {
    global: { plugins: appPlugins([router]) },
    attachTo: document.body
  })

  await flushPromises()

  return { wrapper, router }
}

/** A modal renders outside the page, so its body is read from the document. */
function inModal(selector: string): HTMLElement | null {
  return document.body.querySelector(selector)
}

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

/**
 * A row's actions are behind the display's one control, as the Periods ledger's are: the menu's
 * trigger carries the row's name, and its items render in the top layer, so they are read from the
 * document rather than from the mounted component's tree.
 */
async function chooseRowAction(
  wrapper: Awaited<ReturnType<typeof mountWorkspace>>['wrapper'],
  name: string,
  action: string
): Promise<void> {
  await wrapper.get(`[aria-label="Actions for ${name}"]`).trigger('click')
  await flushPromises()

  const item = [...document.body.querySelectorAll<HTMLElement>('[data-slot="menu-item"]')].find(
    (node) => node.textContent?.trim() === action
  )

  item?.click()
  await flushPromises()
}

describe('the workspace header', () => {
  it('carries the range, the exact handover, the state and the Incidents action', async () => {
    installMockBridge(answers())

    const { wrapper } = await mountWorkspace()

    expect(wrapper.get('h1').text()).toBe('5 Jan 2026 – 12 Jan 2026')
    expect(wrapper.text()).toContain('Handover 5 Jan 2026 14:00 → 12 Jan 2026 14:00')
    expect(wrapper.text()).toContain('Active')
    expect(wrapper.get('[data-test="log-incident"]').text()).toBe('Log incident')
    expect(wrapper.get('[data-test="edit-period"]').text()).toBe('Edit')
  })

  it('marks imported periods in the header and leaves hand-made periods unmarked', async () => {
    installMockBridge(answers({ ...PERIOD, imported: true }))

    const imported = await mountWorkspace()

    expect(imported.wrapper.get('.app-workspace__heading').text()).toContain('incident.io')

    imported.wrapper.unmount()
    document.body.innerHTML = ''
    installMockBridge(answers(PERIOD))

    const handMade = await mountWorkspace()

    expect(handMade.wrapper.get('.app-workspace__heading').text()).not.toContain('incident.io')
  })

  it('offers the three segments as one control', async () => {
    installMockBridge(answers())

    const { wrapper } = await mountWorkspace()

    // `SegmentedControl` is a radio group with one tab stop, not three links.
    expect(wrapper.get('.app-segments').attributes('role')).toBe('radiogroup')
    expect(wrapper.findAll('.app-segments [data-slot="segmented-control-item"]')).toHaveLength(3)
    expect(wrapper.get('.app-segments').text()).toContain('Incidents')
    expect(wrapper.get('.app-segments').text()).toContain('Earnings')
    expect(wrapper.get('.app-segments').text()).toContain('Report')
  })

  it('has no back button and no second header in a segment', async () => {
    installMockBridge(answers())

    const { wrapper } = await mountWorkspace(`/oncall/${PERIOD.id}/earnings`)

    expect(wrapper.find('.app-workspace a[href="/"]').exists()).toBe(false)
    expect(wrapper.findAll('h1')).toHaveLength(1)
    expect(wrapper.text()).not.toContain('My Earnings')
  })

  it('calls a period that has not started scheduled, and still offers the incident action', async () => {
    installMockBridge(answers(SCHEDULED_PERIOD))

    const { wrapper } = await mountWorkspace(`/oncall/${SCHEDULED_PERIOD.id}`)

    expect(wrapper.text()).toContain('Scheduled')
    expect(wrapper.get('[data-test="log-incident"]').text()).toBe('Log incident')
    expect(wrapper.find('[data-test="incidents-scheduled"]').exists()).toBe(false)
  })

  it('names an ended period Ended, not Past', async () => {
    installMockBridge(answers(PAST_PERIOD))

    const { wrapper } = await mountWorkspace(`/oncall/${PAST_PERIOD.id}`)

    expect(wrapper.text()).toContain('Ended')
    expect(wrapper.text()).not.toContain('Past')
    // The badge shares the title's line, so it centres on the heading rather than the title block.
    expect(wrapper.get('.app-workspace__heading .app-badge').text()).toContain('Ended')
  })

  it('shows the envelope message and offers the read again when the period cannot be read', async () => {
    const get = recording(
      failure('ON_CALL_PERIOD_MISSING', 'On-call period not found')
    )

    installMockBridge(answers(PERIOD, { 'onCallPeriods:get': get }))

    const { wrapper } = await mountWorkspace()

    expect(wrapper.text()).toContain('On-call period not found')
    expect(wrapper.text()).toContain('Try again')
    // There is no incidents segment to mount the sheet, so the header offers no action that would
    // only leave a request armed for a later mount.
    expect(wrapper.find('[data-test="log-incident"]').exists()).toBe(false)
  })

  it('offers no incident action while the period read is pending', async () => {
    installMockBridge({
      ...answers(),
      'onCallPeriods:get': () => new Promise(() => {})
    })

    const { wrapper } = await mountWorkspace()

    expect(wrapper.find('[data-test="log-incident"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('Loading…')
  })
})

describe('the workspace segments', () => {
  it('lands on the segment a deep link names', async () => {
    installMockBridge({
      ...answers(),
      'onCallPeriods:getEarnings': () => success({
        periodId: PERIOD.id,
        periodStart: PERIOD.startDateTime,
        periodEnd: PERIOD.endDateTime,
        standbyLines: [],
        incidentLines: [],
        grandTotal: '0.00'
      })
    })

    const { router, wrapper } = await mountWorkspace(`/oncall/${PERIOD.id}/earnings`)

    expect(router.currentRoute.value.name).toBe('period-earnings')
    expect(wrapper.find('[data-test="period-earnings"]').exists()).toBe(true)
    // The header survives the segment: the range is still there.
    expect(wrapper.get('h1').text()).toBe('5 Jan 2026 – 12 Jan 2026')
  })

  it('does not put the earnings total in the Incidents or Report segment', async () => {
    installMockBridge(answers())

    const incidents = await mountWorkspace()

    expect(incidents.wrapper.find('[data-test="grand-total"]').exists()).toBe(false)

    incidents.wrapper.unmount()
    installMockBridge({
      ...answers(),
      'onCallPeriods:getReport': () => success({
        periodId: PERIOD.id,
        periodStart: PERIOD.startDateTime,
        periodEnd: PERIOD.endDateTime,
        incidentCount: 0,
        incidentIds: [],
        holidays: [],
        standbyLines: [],
        overtimeLines: []
      })
    })

    const report = await mountWorkspace(`/oncall/${PERIOD.id}/report`)

    expect(report.wrapper.find('[data-test="grand-total"]').exists()).toBe(false)
  })

  it('puts Enter in MyHR in the Report segment’s action slot, before Edit', async () => {
    installMockBridge({
      ...answers(),
      'onCallPeriods:getReport': () => success({
        periodId: PERIOD.id,
        periodStart: PERIOD.startDateTime,
        periodEnd: PERIOD.endDateTime,
        incidentCount: 0,
        incidentIds: [],
        holidays: [],
        standbyLines: [],
        overtimeLines: []
      })
    })

    const { wrapper } = await mountWorkspace(`/oncall/${PERIOD.id}/report`)
    const actions = wrapper.findAll('.app-workspace__actions button')

    expect(wrapper.find('[data-test="log-incident"]').exists()).toBe(false)
    expect(actions.map((action) => action.text())).toEqual([
      'Copy for MyHR',
      'Enter in MyHR',
      'Edit'
    ])
  })

  it('offers Copy for MyHR only in the Report segment', async () => {
    installMockBridge({
      ...answers(),
      'onCallPeriods:getReport': () => success(REPORT),
      'onCallPeriods:getEarnings': () => success(EARNINGS)
    })

    const report = await mountWorkspace(`/oncall/${PERIOD.id}/report`)

    expect(report.wrapper.find('[data-test="copy-for-myhr"]').exists()).toBe(true)

    report.wrapper.unmount()

    const incidents = await mountWorkspace()

    expect(incidents.wrapper.find('[data-test="copy-for-myhr"]').exists()).toBe(false)

    incidents.wrapper.unmount()

    const earnings = await mountWorkspace(`/oncall/${PERIOD.id}/earnings`)

    expect(earnings.wrapper.find('[data-test="copy-for-myhr"]').exists()).toBe(false)
  })

  it('copies the report as the extension’s JSON and confirms with a toast', async () => {
    const writeText = recording(success(undefined))

    installMockBridge({
      ...answers(),
      'onCallPeriods:getReport': () => success(REPORT),
      'clipboard:writeText': writeText
    })

    const { wrapper } = await mountWorkspace(`/oncall/${PERIOD.id}/report`)
    const copy = wrapper.get('[data-test="copy-for-myhr"]')

    expect(copy.attributes('disabled')).toBeUndefined()

    await copy.trigger('click')
    await flushPromises()

    // The extension pastes the report as one JSON value, exactly as the operation answers it.
    expect(writeText).toHaveBeenCalledExactlyOnceWith({ text: JSON.stringify(REPORT) })
    expect(document.body.textContent).toContain('Report copied for MyHR')
  })
})

describe('the period’s incidents', () => {
  const calculate = recording(success(INCIDENT_OVERTIME))

  it('lists them with their computed overtime summary', async () => {
    installMockBridge(
      answers(PERIOD, {
        'incidents:list': () => success(INCIDENT_PAGE),
        'incidents:calculate': calculate
      })
    )

    const { wrapper } = await mountWorkspace()
    const card = wrapper.get(`[data-test="incident-row-${INCIDENT.id}"]`).element.closest('.app-incident-card')

    expect(card?.textContent).toContain(INCIDENT.name)
    expect(card?.textContent).toContain('7 Jan 2026 02:00 → 7 Jan 2026 04:00')
    const overtime = card?.querySelector('[data-test="incident-overtime"]')

    expect(overtime?.textContent).toBe('2h overtime + 2h 50% allowance')
    // The card truncates the summary, so the whole sentence is its tooltip.
    expect(overtime?.getAttribute('title')).toBe('2h overtime + 2h 50% allowance')

    // The summary is the operation's answer for this incident, not a figure the window derived.
    expect(calculate).toHaveBeenCalledWith({ id: INCIDENT.id })
  })

  it('explains an incident inside working hours instead of showing a figure', async () => {
    installMockBridge(
      answers(PERIOD, {
        'incidents:list': () => success(INCIDENT_PAGE),
        'incidents:calculate': () =>
          failure('INCIDENT_DURING_WORKING_HOURS', 'All hours fall within working hours')
      })
    )

    const { wrapper } = await mountWorkspace()
    const card = wrapper.get(`[data-test="incident-row-${INCIDENT.id}"]`).element.closest('.app-incident-card')

    // The card is still there: the incident is logged, the calculation is what refuses to price it.
    expect(card?.textContent).toContain(INCIDENT.name)
    expect(card?.querySelector('[data-test="incident-overtime"]')?.textContent).toBe(
      'No overtime: every hour of this incident falls inside working hours.'
    )
  })

  it('says a period has no incidents rather than showing an empty body', async () => {
    installMockBridge(answers())

    const { wrapper } = await mountWorkspace()

    expect(wrapper.get('[data-test="no-incidents"]').text()).toContain(
      'No incidents logged for this period.'
    )
    expect(wrapper.find(`[data-test="incident-row-${INCIDENT.id}"]`).exists()).toBe(false)
  })

  it('opens the sheet from the header action and names what is missing when its save is pressed empty', async () => {
    const log = recording(success(INCIDENT))

    installMockBridge(answers(PERIOD, { 'incidents:log': log }))

    const { wrapper } = await mountWorkspace()

    await wrapper.get('[data-test="log-incident"]').trigger('click')
    await flushPromises()

    expect(document.body.textContent).toContain('Log incident')
    expect(
      (inModal('[data-test="incident-save"]') as HTMLButtonElement | null)?.disabled
    ).toBe(false)
    inModal('[data-test="incident-save"]')?.click()
    await flushPromises()

    expect(document.body.textContent).toContain('Enter the incident’s name.')
    expect(document.body.textContent).toContain('Choose the start date and time.')
    expect(document.body.textContent).toContain('Choose the end date and time.')
    expect(log).not.toHaveBeenCalled()
  })

  it('does not reopen the sheet when the segment is left and re-entered', async () => {
    installMockBridge(answers())

    const { wrapper, router } = await mountWorkspace()

    await wrapper.get('[data-test="log-incident"]').trigger('click')
    await flushPromises()

    const cancel = [...document.body.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Cancel'
    )

    cancel?.click()
    await flushPromises()

    expect(document.body.querySelector('[role="dialog"]')).toBeNull()

    await router.push(`/oncall/${PERIOD.id}/earnings`)
    await flushPromises()
    await router.push(`/oncall/${PERIOD.id}`)
    await flushPromises()

    // The request was consumed, not left armed by the module-level counter.
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
  })

  it('opens the edit dialog from the stored incident', async () => {
    installMockBridge(
      answers(PERIOD, {
        'incidents:list': () => success(INCIDENT_PAGE),
        'incidents:calculate': calculate
      })
    )

    const { wrapper } = await mountWorkspace()

    await chooseRowAction(wrapper, INCIDENT.name, 'Edit…')

    const name = inModal('[data-test="incident-name"]') as HTMLInputElement | null

    expect(document.body.textContent).toContain('Edit incident')
    expect(name?.value).toBe(INCIDENT.name)
  })

  it('deletes only after the confirmation, then re-reads the page', async () => {
    const remove = recording(success(undefined))
    const list = recording(success(INCIDENT_PAGE))

    installMockBridge(
      answers(PERIOD, {
        'incidents:list': list,
        'incidents:calculate': calculate,
        'incidents:delete': remove
      })
    )

    const { wrapper } = await mountWorkspace()

    await chooseRowAction(wrapper, INCIDENT.name, 'Delete…')

    expect(document.body.textContent).toContain('Delete incident')
    expect(remove).not.toHaveBeenCalled()

    const readsBefore = list.mock.calls.length

    inModal('[data-test="incident-delete-confirm"]')?.click()
    await flushPromises()

    expect(remove).toHaveBeenCalledWith({ id: INCIDENT.id })
    // The row is gone, so the page it was on is asked for again.
    expect(list.mock.calls).toHaveLength(readsBefore + 1)
  })
})
