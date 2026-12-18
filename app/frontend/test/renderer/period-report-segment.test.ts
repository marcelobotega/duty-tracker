import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import PeriodReportSegment from '~/pages/PeriodReportSegment.vue'
import { appRoutes } from '~/router'
import { appPlugins } from './support/app'
import { HOLIDAYS, PERIOD, REPORT } from './support/data'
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

  it('groups the day entries by rate type, at the dropped scale and with the capped mark', async () => {
    installMockBridge({ 'onCallPeriods:getReport': () => success(REPORT) })

    const wrapper = await mountReport()
    const mondayToSaturday = wrapper.get('[data-test="standby-WEEKDAY_SATURDAY"]')
    const sundayHoliday = wrapper.get('[data-test="standby-SUNDAY_HOLIDAY"]')

    // A day's rate type decides which MyHR option prices it, so the two groups split on it.
    expect(mondayToSaturday.text()).toContain('5 Jan 2026')
    expect(mondayToSaturday.text()).toContain('7 Jan 2026')
    expect(mondayToSaturday.text()).not.toContain('6 Jan 2026')
    expect(sundayHoliday.text()).toContain('6 Jan 2026')
    expect(sundayHoliday.text()).toContain('Holiday')
    expect(sundayHoliday.text()).not.toContain('5 Jan 2026')

    expect(mondayToSaturday.get('h2').text()).toBe('Standby: Monday-Saturday')
    expect(sundayHoliday.get('h2').text()).toBe('Standby: Sunday/Holiday')
    expect(mondayToSaturday.text()).toContain('7')
    expect(mondayToSaturday.text()).toContain('15')
    expect(mondayToSaturday.text()).toContain('Capped at 15h')
    // The badge precedes the figure, so capped hours keep the column's right edge.
    const cappedRow = mondayToSaturday
      .findAll('tbody tr')
      .find((row) => row.text().includes('Capped at 15h'))

    expect(cappedRow?.text().indexOf('Capped at 15h')).toBeLessThan(
      cappedRow?.text().lastIndexOf('15') ?? -1
    )
    expect(sundayHoliday.text()).toContain('24')
    // `7.0000` is the stored scale, not a figure a reader types.
    expect(wrapper.text()).not.toContain('7.0000')
  })

  it('shows the overtime lines as the MyHR entries they are', async () => {
    installMockBridge({ 'onCallPeriods:getReport': () => success(REPORT) })

    const wrapper = await mountReport()
    const overtime = wrapper.get('[data-test="overtime-lines"]')

    expect(overtime.text()).toContain('7 Jan 2026')
    expect(overtime.text()).toContain('Overtime hours')
    expect(overtime.text()).toContain('Extra Hours 50% · Hours overtime all 50%')
    expect(overtime.text()).toContain('2')
    // The plan is the section's, not a column's: every line under it registers under the same one.
    expect(wrapper.text()).toContain('NL Overtime Hours')
  })

  it('prints no total anywhere', async () => {
    installMockBridge({ 'onCallPeriods:getReport': () => success(REPORT) })

    const wrapper = await mountReport()

    expect(wrapper.find('[data-test="grand-total"]').exists()).toBe(false)
    expect(wrapper.find('.app-pinned-total').exists()).toBe(false)
  })

  it('says a period has no overtime rather than showing an empty table', async () => {
    installMockBridge({
      'onCallPeriods:getReport': () => success({ ...REPORT, overtimeLines: [] })
    })

    const wrapper = await mountReport()

    expect(wrapper.get('[data-test="overtime-lines"]').text()).toContain(
      'No overtime in this period.'
    )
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
    expect(wrapper.find('[data-test="standby-WEEKDAY_SATURDAY"]').exists()).toBe(false)
  })

  it('asks for the report of the period in the route', async () => {
    const report = recording(success(REPORT))

    installMockBridge({ 'onCallPeriods:getReport': report })

    await mountReport('/oncall/42/report')

    expect(report).toHaveBeenCalledWith({ id: 42 })
  })
})
