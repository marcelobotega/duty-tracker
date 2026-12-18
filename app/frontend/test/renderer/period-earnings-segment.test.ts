import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import PeriodEarningsSegment from '~/pages/PeriodEarningsSegment.vue'
import { appRoutes } from '~/router'
import { appPlugins } from './support/app'
import { EARNINGS, INCIDENT, PERIOD } from './support/data'
import { failure, installMockBridge, recording, success } from './support/mock-bridge'

/**
 * The `Earnings` segment (#610): the standby display, the incident subtotals and the one pinned
 * total. It is mounted on its own — the workspace's header and segment control are the parent's —
 * so this suite is about what the segment prints, not about the frame around it.
 */
async function mountEarnings(path = `/oncall/${PERIOD.id}/earnings`) {
  const router = createRouter({ history: createMemoryHistory(), routes: appRoutes })

  await router.push(path)
  await router.isReady()

  const periodId = Number(path.split('/')[2])

  // The segment is handed its period by the workspace, which resolves it; `Current` has no `:id`.
  const wrapper = mount(PeriodEarningsSegment, {
    props: { periodId },
    global: { plugins: appPlugins([router]) }
  })

  await flushPromises()

  return wrapper
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the Earnings segment', () => {
  it('shows the standby lines, the incident subtotals and the one pinned total', async () => {
    installMockBridge({ 'onCallPeriods:getEarnings': () => success(EARNINGS) })

    const wrapper = await mountEarnings()

    const standby = wrapper.get('[data-test="standby-lines"]')

    expect(standby.text()).toContain('Monday')
    expect(standby.text()).toContain('On-call Monday–Saturday')
    expect(standby.text()).toContain('7')
    expect(standby.text()).toContain('€15.68')
    expect(standby.text()).toContain('On-call Sunday / Holiday')
    expect(standby.text()).toContain('24')

    const incident = wrapper.get('[data-test="incident-lines"]')

    expect(incident.text()).toContain(INCIDENT.name)
    expect(incident.text()).toContain('2h overtime + 2h 50% allowance')
    expect(incident.text()).toContain('€20.00')

    // The total is the one row the display's answer closes with, pinned to the segment's bottom.
    const total = wrapper.findAll('[data-test="grand-total"]')

    expect(total).toHaveLength(1)
    expect(total[0]?.text()).toContain('€93.28')
    expect(total[0]?.text()).toContain('Grand total (bruto)')
  })

  it('has no header, back button or action of its own', async () => {
    installMockBridge({ 'onCallPeriods:getEarnings': () => success(EARNINGS) })

    const wrapper = await mountEarnings()

    expect(wrapper.find('h1').exists()).toBe(false)
    expect(wrapper.find('a[href="/oncall/1"]').exists()).toBe(false)
    expect(wrapper.findAll('button')).toHaveLength(0)
  })

  it('marks a capped day, because its hours are the cap and not the day it held', async () => {
    installMockBridge({ 'onCallPeriods:getEarnings': () => success(EARNINGS) })

    const wrapper = await mountEarnings()
    const rows = wrapper.findAll('tbody tr')
    const monday = rows.find((row) => row.text().includes('5 Jan 2026'))
    const wednesday = rows.find((row) => row.text().includes('7 Jan 2026'))

    expect(monday?.text()).not.toContain('Capped at 15h')
    expect(wednesday?.text()).toContain('Capped at 15h')
    // The badge precedes the figure, so capped hours keep the column's right edge.
    expect(wednesday?.text().indexOf('Capped at 15h')).toBeLessThan(
      wednesday?.text().lastIndexOf('15') ?? -1
    )
  })

  it('says a period has no incident hours rather than showing an empty table', async () => {
    installMockBridge({
      'onCallPeriods:getEarnings': () => success({ ...EARNINGS, incidentLines: [] })
    })

    const wrapper = await mountEarnings()

    expect(wrapper.get('[data-test="no-incidents"]').text()).toContain(
      'No incidents in this period.'
    )
    expect(wrapper.find('[data-test="incident-lines"]').exists()).toBe(false)
    expect(wrapper.get('[data-test="grand-total"]').text()).toContain('€93.28')
  })

  it('shows the envelope message when the calculation is refused', async () => {
    installMockBridge({
      'onCallPeriods:getEarnings': () =>
        failure('PROFILE_MISSING', 'EngineerProfile not found')
    })

    const wrapper = await mountEarnings()

    expect(wrapper.text()).toContain('EngineerProfile not found')
    expect(wrapper.find('[data-test="standby-lines"]').exists()).toBe(false)
  })

  it('asks for the earnings of the period in the route', async () => {
    const earnings = recording(success(EARNINGS))

    installMockBridge({ 'onCallPeriods:getEarnings': earnings })

    await mountEarnings('/oncall/42/earnings')

    expect(earnings).toHaveBeenCalledWith({ id: 42 })
  })
})
