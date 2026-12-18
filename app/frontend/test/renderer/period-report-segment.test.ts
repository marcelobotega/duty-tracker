import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import PeriodWorkspaceHeader from '~/components/PeriodWorkspaceHeader.vue'
import ToastRegion from '~/components/ToastRegion.vue'
import { useMyhrCopy } from '~/composables/useMyhrCopy'
import PeriodReportSegment from '~/pages/PeriodReportSegment.vue'
import { appRoutes } from '~/router'
import { toast } from '~/toast'
import { appPlugins } from './support/app'
import { HOLIDAYS, NOW, PERIOD, REPORT } from './support/data'
import { failure, installMockBridge, recording, success } from './support/mock-bridge'

/**
 * The `Report` segment (#610): the minimal summary, the fixed time-for-time note, and the standby
 * and overtime displays. It is mounted on its own — the workspace's header is the parent's — and
 * the segment prints no total: that figure belongs to `Earnings`.
 */
async function mountReport(path = `/oncall/${PERIOD.id}/report`) {
  const router = createRouter({ history: createMemoryHistory(), routes: appRoutes })

  await router.push(path)
  await router.isReady()

  const periodId = Number(path.split('/')[2])

  // The segment is handed its period by the workspace, which resolves it; `Current` has no `:id`.
  const wrapper = mount(PeriodReportSegment, {
    props: { periodId },
    global: { plugins: appPlugins([router]) }
  })

  await flushPromises()

  return wrapper
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the Report segment', () => {
  it('summarises the period with its handover, incident count and holidays', async () => {
    installMockBridge({ 'onCallPeriods:getReport': () => success(REPORT) })

    const wrapper = await mountReport()
    const summary = wrapper.get('.app-report-summary')

    // One range, with the timing: no bare `Period` row restating the handover's dates.
    expect(summary.findAll('dt').map((term) => term.text())).toEqual([
      'Handover',
      'Incidents',
      'Holidays'
    ])
    expect(summary.text()).toContain('5 Jan 2026 14:00 → 12 Jan 2026 14:00')
    expect(summary.text()).not.toContain('5 Jan 2026 → 12 Jan 2026')
    expect(summary.text()).toContain('Incidents')
    expect(summary.text()).toContain('1')

    // The holidays the calculation used, not a count: a reader checks the day's rate against them.
    for (const holiday of HOLIDAYS) {
      expect(wrapper.get('[data-test="holidays"]').text()).toContain(holiday.name)
    }
  })

  it('carries the one fixed time-for-time note under the summary', async () => {
    installMockBridge({ 'onCallPeriods:getReport': () => success(REPORT) })

    const wrapper = await mountReport()

    expect(wrapper.get('[data-test="report-note"]').text()).toBe(
      'A day off, or a part-time day, is time-for-time, not overtime. Discuss it with your manager.'
    )
  })

  it('walks the period day by day, with each day priced by its rate type', async () => {
    installMockBridge({ 'onCallPeriods:getReport': () => success(REPORT) })

    const wrapper = await mountReport()
    const days = wrapper.findAll('[data-test="report-day"]')

    expect(days).toHaveLength(3)
    expect(days.map((day) => day.attributes('data-date'))).toEqual([
      '2026-01-05',
      '2026-01-06',
      '2026-01-07'
    ])

    // A day's rate type decides which MyHR option prices it, so the day names its option itself.
    const mondayToSaturday = days[0]!
    const sundayHoliday = days[1]!
    const cappedDay = days[2]!

    expect(mondayToSaturday.text()).toContain('5 Jan 2026')
    expect(mondayToSaturday.text()).toContain('Monday')
    expect(mondayToSaturday.text()).toContain('Standby · Monday-Saturday')
    expect(mondayToSaturday.text()).toContain('7 h')
    expect(sundayHoliday.text()).toContain('6 Jan 2026')
    expect(sundayHoliday.text()).toContain('Holiday')
    expect(sundayHoliday.text()).toContain('Standby · Sunday/Holiday')
    expect(sundayHoliday.text()).toContain('24 h')
    expect(cappedDay.text()).toContain('7 Jan 2026')
    expect(cappedDay.text()).toContain('Wednesday')
    expect(cappedDay.text()).toContain('Standby · Monday-Saturday')
    expect(cappedDay.text()).toContain('Capped at 15h')
    // The badge precedes the figure, so capped hours keep the row's right edge.
    expect(cappedDay.text().indexOf('Capped at 15h')).toBeLessThan(
      cappedDay.text().indexOf('15 h')
    )
    // `7.0000` is the stored scale, not a figure a reader types.
    expect(wrapper.text()).not.toContain('7.0000')
  })

  it('shows the overtime lines on their date as the MyHR entries they are', async () => {
    installMockBridge({ 'onCallPeriods:getReport': () => success(REPORT) })

    const wrapper = await mountReport()
    const day = wrapper
      .findAll('[data-test="report-day"]')
      .find((candidate) => candidate.text().includes('7 Jan 2026'))
    const overtime = day?.findAll('[data-test="overtime-line"]') ?? []

    expect(overtime).toHaveLength(2)
    expect(day?.text()).toContain('Overtime hours')
    expect(day?.text()).toContain('Extra Hours 50% · Hours overtime all 50%')
    expect(day?.text()).toContain('2 h')
    // The plan is the card's, not a column's: every line under it registers under the same one.
    expect(day?.text()).toContain('NL Overtime Hours')
  })

  it('prints no total anywhere', async () => {
    installMockBridge({ 'onCallPeriods:getReport': () => success(REPORT) })

    const wrapper = await mountReport()

    expect(wrapper.find('[data-test="grand-total"]').exists()).toBe(false)
    expect(wrapper.find('.app-pinned-total').exists()).toBe(false)
  })

  it('says a period has no overtime rather than showing an empty timeline entry', async () => {
    installMockBridge({
      'onCallPeriods:getReport': () => success({ ...REPORT, overtimeLines: [] })
    })

    const wrapper = await mountReport()

    expect(wrapper.get('[data-test="overtime-empty"]').text()).toBe(
      'No overtime in this period.'
    )
    expect(wrapper.find('[data-test="overtime-line"]').exists()).toBe(false)
  })

  it('has no header, back button or action of its own', async () => {
    installMockBridge({ 'onCallPeriods:getReport': () => success(REPORT) })

    const wrapper = await mountReport()

    expect(wrapper.find('h1').exists()).toBe(false)
    expect(wrapper.find('a[href="/oncall/1"]').exists()).toBe(false)
    expect(wrapper.findAll('button')).toHaveLength(0)
  })

  it('shows the envelope message when the report is refused', async () => {
    installMockBridge({
      'onCallPeriods:getReport': () => failure('PROFILE_MISSING', 'EngineerProfile not found')
    })

    const wrapper = await mountReport()

    expect(wrapper.text()).toContain('EngineerProfile not found')
    expect(wrapper.find('[data-test="report-timeline"]').exists()).toBe(false)
  })

  it('asks for the report of the period in the route', async () => {
    const report = recording(success(REPORT))

    installMockBridge({ 'onCallPeriods:getReport': report })

    await mountReport('/oncall/42/report')

    expect(report).toHaveBeenCalledWith({ id: 42 })
  })
})

/**
 * The segment arms the workspace header's `Copy for MyHR`, so the two are mounted together here: a
 * host with the real header, the real segment and the same three lines `PeriodWorkspacePage` uses.
 * The composable is module-scoped, which is exactly what the races below are about.
 */
const CopyHost = defineComponent({
  props: { periodId: { type: Number, required: true } },
  setup(props) {
    const { copy, readyFor } = useMyhrCopy()
    const canCopy = computed(() => readyFor(props.periodId))

    return () =>
      h('div', [
        h(PeriodWorkspaceHeader, {
          period: PERIOD,
          now: NOW.now,
          selected: 'period-report',
          canCopy: canCopy.value,
          onCopy: () => void copy(props.periodId)
        }),
        h(PeriodReportSegment, { periodId: props.periodId }),
        h(ToastRegion)
      ])
  }
})

async function mountCopyHost(periodId = PERIOD.id) {
  const router = createRouter({ history: createMemoryHistory(), routes: appRoutes })

  await router.push(`/oncall/${periodId}/report`)
  await router.isReady()

  const wrapper = mount(CopyHost, {
    props: { periodId },
    global: { plugins: appPlugins([router]) },
    attachTo: document.body
  })

  await flushPromises()

  return wrapper
}

describe('Copy for MyHR arming', () => {
  it('keeps Copy disabled until the report answers, then arms it', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })

    installMockBridge({
      'onCallPeriods:getReport': async () => {
        await gate

        return success(REPORT)
      }
    })

    const wrapper = await mountCopyHost()
    const copy = wrapper.get('[data-test="copy-for-myhr"]')

    expect(copy.attributes('disabled')).toBeDefined()

    release()
    await flushPromises()

    expect(copy.attributes('disabled')).toBeUndefined()

    wrapper.unmount()
  })

  it('copies the armed report as one JSON value', async () => {
    const writeText = recording(success(undefined))

    installMockBridge({
      'onCallPeriods:getReport': () => success(REPORT),
      'clipboard:writeText': writeText
    })

    const wrapper = await mountCopyHost()

    await wrapper.get('[data-test="copy-for-myhr"]').trigger('click')
    await flushPromises()

    expect(writeText).toHaveBeenCalledExactlyOnceWith({ text: JSON.stringify(REPORT) })
    expect(document.body.textContent).toContain('Report copied for MyHR')

    wrapper.unmount()
  })

  it('keeps Copy disabled when the read fails, even with a cached answer', async () => {
    // First screen: a cached answer for this period, armed and copyable.
    installMockBridge({ 'onCallPeriods:getReport': () => success(REPORT) })

    const first = await mountCopyHost()
    expect(first.get('[data-test="copy-for-myhr"]').attributes('disabled')).toBeUndefined()
    first.unmount()

    // Second screen: the same period, but the read fails. The cache must not leave Copy enabled.
    installMockBridge({
      'onCallPeriods:getReport': () => failure('INTERNAL', 'The operation failed unexpectedly.')
    })

    const second = await mountCopyHost()

    expect(second.text()).toContain('The operation failed unexpectedly.')
    expect(second.get('[data-test="copy-for-myhr"]').attributes('disabled')).toBeDefined()

    second.unmount()
  })

  it('says nothing when a copy lands after its screen unmounted', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const writeText = vi.fn(async () => {
      await gate

      return success(undefined)
    })

    installMockBridge({
      'onCallPeriods:getReport': () => success(REPORT),
      'clipboard:writeText': writeText
    })

    const toastsBefore = toast.queue.toasts().length
    const wrapper = await mountCopyHost()

    await wrapper.get('[data-test="copy-for-myhr"]').trigger('click')
    wrapper.unmount()

    release()
    await flushPromises()

    expect(writeText).toHaveBeenCalledTimes(1)
    // The owner went away while the write was in flight: no success toast for a dead screen.
    expect(toast.queue.toasts()).toHaveLength(toastsBefore)
  })
})
