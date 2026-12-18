import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import App from '~/App.vue'
import { useReportWalk } from '~/composables/useReportWalk'
import { appRoutes } from '~/router'
import { appPlugins } from './support/app'
import { FULL_WEEK_REPORT, NOW, PERIOD } from './support/data'
import {
  SET_UP,
  installMockBridge,
  recording,
  success
} from './support/mock-bridge'

/**
 * The walk (#613): `Enter in MyHR` opens one entry at a time in the form's order, never the report's
 * grouping. The suite mounts through the workspace, because the action is the header's and the sheet
 * reads the answer the report segment already holds.
 */
async function mountReport(report = recording(success(FULL_WEEK_REPORT))) {
  const router = createRouter({ history: createMemoryHistory(), routes: appRoutes })

  await router.push(`/oncall/${PERIOD.id}/report`)
  await router.isReady()

  installMockBridge({
    'setup:status': () => SET_UP,
    'clock:now': () => success(NOW),
    'onCallPeriods:get': () => success(PERIOD),
    'onCallPeriods:getReport': report
  })

  const wrapper = mount(App, {
    global: { plugins: appPlugins([router]) },
    attachTo: document.body
  })

  await flushPromises()

  return { wrapper, report }
}

function sheet() {
  return document.querySelector<HTMLElement>('[data-slot="dialog-content"]')
}

function text(selector: string): string {
  return document.querySelector<HTMLElement>(selector)?.textContent?.trim() ?? ''
}

async function openWalk(wrapper: Awaited<ReturnType<typeof mountReport>>['wrapper']) {
  const trigger = wrapper.get('[data-test="enter-in-myhr"]')

  ;(trigger.element as HTMLElement).focus()
  await trigger.trigger('click')
  await flushPromises()

  return trigger
}

async function press(wrapper: Awaited<ReturnType<typeof mountReport>>['wrapper'], test: string) {
  await wrapper.get(`[data-test="${test}"]`).trigger('click')
  await flushPromises()
}

function pressBackdrop(): void {
  const backdrop = document.querySelector<HTMLElement>('[data-slot="dialog-backdrop"]')

  backdrop?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
  backdrop?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }))
}

enableAutoUnmount(afterEach)

afterEach(() => {
  useReportWalk().close()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('the walk', () => {
  it('opens from Enter in MyHR and counts the report’s own drawn lines', async () => {
    const { wrapper } = await mountReport()

    await openWalk(wrapper)

    expect(sheet()?.querySelector('.app-dialog__title')?.textContent).toBe('Enter in MyHR')
    expect(text('[data-test="walk-count"]')).toBe('Entry 1 of 16')
    expect(text('[data-test="walk-period"]')).toBe(
      '1 Dec 2025 14:00 → 8 Dec 2025 14:00'
    )
    // `7.0000` is the store's scale, not the figure the reader types.
    expect(text('[data-test="walk-hours"]')).toBe('7')
  })

  it('walks standby by rate type then date, then the overtime lines in the answer’s order', async () => {
    const { wrapper } = await mountReport()

    await openWalk(wrapper)

    const seen: string[] = []

    for (let entry = 0; entry < 16; entry++) {
      seen.push(
        `${text('[data-test="walk-plan"]')} | ${text('[data-test="walk-option"]')} | ${text('[data-test="walk-date"]')} | ${text('[data-test="walk-hours"]')}`
      )

      if (entry < 15) {
        await press(wrapper, 'walk-next')
      }
    }

    expect(seen).toEqual([
      'NL Allowances - Standby allowance | Monday-Saturday | 1 Dec 2025 | 7',
      'NL Allowances - Standby allowance | Monday-Saturday | 2 Dec 2025 | 15',
      'NL Allowances - Standby allowance | Monday-Saturday | 3 Dec 2025 | 15',
      'NL Allowances - Standby allowance | Monday-Saturday | 5 Dec 2025 | 15',
      'NL Allowances - Standby allowance | Monday-Saturday | 6 Dec 2025 | 24',
      'NL Allowances - Standby allowance | Monday-Saturday | 8 Dec 2025 | 9',
      'NL Allowances - Standby allowance | Sunday/Holiday | 4 Dec 2025 | 24',
      'NL Allowances - Standby allowance | Sunday/Holiday | 7 Dec 2025 | 24',
      'NL Overtime Hours | Overtime hours | 1 Dec 2025 | 3',
      'NL Overtime Hours | Extra Hours 35% · Hours overtime all 35% | 1 Dec 2025 | 3',
      'NL Overtime Hours | Overtime hours | 4 Dec 2025 | 1',
      'NL Overtime Hours | Extra Hours 100% · Hours overtime all 100% | 4 Dec 2025 | 1',
      'NL Overtime Hours | Overtime hours | 5 Dec 2025 | 1',
      'NL Overtime Hours | Extra Hours 50% · Hours overtime all 50% | 5 Dec 2025 | 1',
      'NL Overtime Hours | Overtime hours | 6 Dec 2025 | 1',
      'NL Overtime Hours | Extra Hours 50% · Hours overtime all 50% | 6 Dec 2025 | 1'
    ])
  })

  it('names the holiday beside the option that prices it', async () => {
    const { wrapper } = await mountReport()

    await openWalk(wrapper)

    for (let step = 0; step < 6; step++) {
      await press(wrapper, 'walk-next')
    }

    expect(text('[data-test="walk-count"]')).toBe('Entry 7 of 16')
    expect(text('[data-test="walk-option"]')).toBe('Sunday/Holiday')
    expect(text('[data-test="walk-holiday"]')).toBe('Company day')

    await press(wrapper, 'walk-next')

    // The next Sunday is not a holiday, so the option stands alone.
    expect(text('[data-test="walk-count"]')).toBe('Entry 8 of 16')
    expect(document.querySelector('[data-test="walk-holiday"]')).toBeNull()
  })

  it('starts focus on Next and walks with the arrow keys', async () => {
    const { wrapper } = await mountReport()

    await openWalk(wrapper)

    expect(document.activeElement?.textContent?.trim()).toBe('Next')

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await flushPromises()

    expect(text('[data-test="walk-count"]')).toBe('Entry 2 of 16')

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    await flushPromises()

    expect(text('[data-test="walk-count"]')).toBe('Entry 1 of 16')
  })

  it('keeps Back in place but disabled on entry 1, and turns Next into Done on the last', async () => {
    const { wrapper } = await mountReport()

    await openWalk(wrapper)

    expect(wrapper.get('[data-test="walk-back"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-test="walk-next"]').text()).toBe('Next')

    await press(wrapper, 'walk-next')

    expect(wrapper.get('[data-test="walk-back"]').attributes('disabled')).toBeUndefined()
    expect(text('[data-test="walk-count"]')).toBe('Entry 2 of 16')

    await press(wrapper, 'walk-back')

    expect(text('[data-test="walk-count"]')).toBe('Entry 1 of 16')

    for (let step = 0; step < 15; step++) {
      await press(wrapper, 'walk-next')
    }

    expect(text('[data-test="walk-count"]')).toBe('Entry 16 of 16')
    expect(wrapper.find('[data-test="walk-next"]').exists()).toBe(false)
    expect(wrapper.get('[data-test="walk-done"]').text()).toBe('Done')
  })

  it('announces each entry politely, with the holiday left off the option it names', async () => {
    const { wrapper } = await mountReport()

    await openWalk(wrapper)

    for (let step = 0; step < 6; step++) {
      await press(wrapper, 'walk-next')
    }

    const announcement = document.querySelector<HTMLElement>('[data-test="walk-announcement"]')

    // An <output> carries the status role implicitly; no explicit role is declared.
    expect(announcement?.tagName).toBe('OUTPUT')
    expect(announcement?.getAttribute('aria-live')).toBe('polite')
    expect(announcement?.textContent?.trim()).toBe(
      'Entry 7 of 16. NL Allowances - Standby allowance. Sunday/Holiday. 4 December 2025. 24 hours.'
    )
  })

  it('closes on Escape, the backdrop and the close button, losing nothing and returning focus', async () => {
    const { wrapper } = await mountReport()

    const trigger = await openWalk(wrapper)

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()

    expect(sheet()).toBeNull()
    expect(document.activeElement).toBe(trigger.element)

    await trigger.trigger('click')
    await flushPromises()
    pressBackdrop()
    await flushPromises()

    expect(sheet()).toBeNull()
    expect(document.activeElement).toBe(trigger.element)

    await trigger.trigger('click')
    await flushPromises()
    document.querySelector<HTMLElement>('[aria-label="Close"]')?.click()
    await flushPromises()

    expect(sheet()).toBeNull()
    expect(document.activeElement).toBe(trigger.element)
    // The report behind the sheet is untouched: same summary, same displays.
    expect(wrapper.get('.app-report-summary').text()).toContain('1 Dec 2025 14:00 → 8 Dec 2025 14:00')
  })

  it('starts a reopened walk at entry 1 and reads the answer only once', async () => {
    const { wrapper, report } = await mountReport()

    await openWalk(wrapper)

    for (let step = 0; step < 5; step++) {
      await press(wrapper, 'walk-next')
    }

    document.querySelector<HTMLElement>('[aria-label="Close"]')?.click()
    await flushPromises()

    await openWalk(wrapper)

    expect(text('[data-test="walk-count"]')).toBe('Entry 1 of 16')
    expect(report).toHaveBeenCalledTimes(1)
  })

  it('finishes with Done, which closes the sheet and claims nothing', async () => {
    const { wrapper } = await mountReport()

    await openWalk(wrapper)

    for (let step = 0; step < 15; step++) {
      await press(wrapper, 'walk-next')
    }

    await press(wrapper, 'walk-done')

    expect(sheet()).toBeNull()
    expect(wrapper.text()).not.toContain('All 16 entries entered')
    expect(wrapper.text()).not.toContain('Entered')
  })
})
