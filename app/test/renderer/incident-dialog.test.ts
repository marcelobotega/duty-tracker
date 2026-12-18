import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import IncidentDialog from '~/components/IncidentDialog.vue'
import { appPlugins } from './support/app'
import { PERIOD } from './support/data'

/**
 * The incident sheet at its public seam (#501): a reader fills the fields the way the window
 * receives them — date text committed on Enter or on leaving, time segments typed — and presses
 * the footer. A refused press must say which rule refused on the field that caused it; a save
 * held disabled with no complaint is the dead end this suite guards.
 */
enableAutoUnmount(afterEach)

afterEach(() => {
  document.body.innerHTML = ''
})

function render(save: (values: unknown) => Promise<void>) {
  return mount(IncidentDialog, {
    props: { mode: 'create', period: PERIOD, save },
    global: { plugins: appPlugins() },
    attachTo: document.body
  })
}

type Dialog = ReturnType<typeof render>

function field(wrapper: Dialog, test: string) {
  return wrapper.find(`[data-test="${test}"]`)
}

/** Typing a date the way the picker takes it: text in, committed on Enter and on leaving. */
async function typeDate(wrapper: Dialog, test: string, text: string): Promise<void> {
  const input = field(wrapper, test).find('[data-slot="date-picker-input"]')

  await input.setValue(text)
  await input.trigger('keydown', { key: 'Enter' })
  await input.trigger('focusout')
  await flushPromises()
}

async function typeTime(
  wrapper: Dialog,
  test: string,
  hour: string,
  minute: string
): Promise<void> {
  const time = field(wrapper, test).find('[data-slot="time-input"]')

  await time.find('[data-type="hour"]').setValue(hour)
  await time.find('[data-type="minute"]').setValue(minute)
  await flushPromises()
}

function saveButton(wrapper: Dialog): HTMLButtonElement {
  return wrapper.get('[data-test="incident-save"]').element as HTMLButtonElement
}

describe('IncidentDialog', () => {
  it('names the period bound when the window starts before it, instead of holding save disabled in silence', async () => {
    const save = vi.fn(async () => {})
    const wrapper = render(save)

    await wrapper.get('[data-test="incident-name"]').setValue('Database failover')
    // The period opens 2026-01-05T14:00; the incident starts a minute before it.
    await typeDate(wrapper, 'incident-start', '05/01/2026')
    await typeTime(wrapper, 'incident-start', '13', '59')
    await typeDate(wrapper, 'incident-end', '05/01/2026')
    await typeTime(wrapper, 'incident-end', '15', '00')

    expect(saveButton(wrapper).disabled).toBe(false)

    saveButton(wrapper).click()
    await flushPromises()

    expect(wrapper.text()).toContain('The start must stay inside the on-call period.')
    expect(save).not.toHaveBeenCalled()
  })

  it('refuses the stale value when an unreadable date is left by pressing save', async () => {
    const save = vi.fn(async () => {})
    const wrapper = render(save)

    await wrapper.get('[data-test="incident-name"]').setValue('Database failover')
    await typeDate(wrapper, 'incident-start', '05/01/2026')
    await typeTime(wrapper, 'incident-start', '15', '00')
    await typeDate(wrapper, 'incident-end', '05/01/2026')
    await typeTime(wrapper, 'incident-end', '16', '00')

    // The reader overwrites the start date with text no calendar can read, then presses save:
    // leaving the field and the press land in the same beat, before any flush. The model still
    // holds the readable start typed above, so only the field's verdict can stop the save.
    const input = field(wrapper, 'incident-start').find('[data-slot="date-picker-input"]')

    await input.setValue('39/01/2026')
    input.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    input.element.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    saveButton(wrapper).click()
    await flushPromises()

    expect(wrapper.text()).toContain('Enter a valid start date and time.')
    expect(save).not.toHaveBeenCalled()
  })

  it('saves the dates as typed when they are left by pressing save, without an Enter first', async () => {
    const save = vi.fn(async () => {})
    const wrapper = render(save)

    await wrapper.get('[data-test="incident-name"]').setValue('Database failover')
    await typeTime(wrapper, 'incident-start', '15', '00')
    await typeTime(wrapper, 'incident-end', '16', '00')

    // Dates typed last and left uncommitted: no Enter, the next stop is the footer itself.
    for (const test of ['incident-start', 'incident-end']) {
      await field(wrapper, test).find('[data-slot="date-picker-input"]').setValue('05/01/2026')
    }

    for (const test of ['incident-start', 'incident-end']) {
      const input = field(wrapper, test).find('[data-slot="date-picker-input"]')

      input.element.dispatchEvent(new FocusEvent('blur'))
      input.element.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    }
    saveButton(wrapper).click()
    await flushPromises()

    expect(save).toHaveBeenCalledWith({
      name: 'Database failover',
      startDateTime: '2026-01-05T15:00',
      endDateTime: '2026-01-05T16:00'
    })
  })

  it('saves a window that ends on the same date', async () => {
    const save = vi.fn(async () => {})
    const wrapper = render(save)

    await wrapper.get('[data-test="incident-name"]').setValue('Database failover')
    await typeDate(wrapper, 'incident-start', '07/01/2026')
    await typeTime(wrapper, 'incident-start', '08', '00')
    await typeDate(wrapper, 'incident-end', '07/01/2026')
    await typeTime(wrapper, 'incident-end', '11', '00')
    saveButton(wrapper).click()
    await flushPromises()

    expect(wrapper.text()).not.toContain('cannot be in the future')
    expect(save).toHaveBeenCalledWith({
      name: 'Database failover',
      startDateTime: '2026-01-07T08:00',
      endDateTime: '2026-01-07T11:00'
    })
  })

  it('saves a window that ends on a later day inside the period', async () => {
    const save = vi.fn(async () => {})
    const wrapper = render(save)

    await wrapper.get('[data-test="incident-name"]').setValue('Database failover')
    await typeDate(wrapper, 'incident-start', '07/01/2026')
    await typeTime(wrapper, 'incident-start', '08', '00')
    await typeDate(wrapper, 'incident-end', '09/01/2026')
    await typeTime(wrapper, 'incident-end', '11', '00')
    saveButton(wrapper).click()
    await flushPromises()

    expect(wrapper.text()).not.toContain('cannot be in the future')
    expect(save).toHaveBeenCalledWith({
      name: 'Database failover',
      startDateTime: '2026-01-07T08:00',
      endDateTime: '2026-01-09T11:00'
    })
  })
})
