import { PopoverContent } from '@ui-sdk/vue/popover'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import AppTimeInput from '~/components/AppTimeInput.vue'
import { appPlugins } from './support/app'

/**
 * AppTimeInput's contract: the app's one time entrance, at minute granularity on a 24-hour
 * clock, writing the stored `HH:MM` text. Every surface that asks for a time — the period and
 * incident fields' time half, Settings' working hours and allowance slots — enters it through
 * this wrapper, so the locale and clock are decided here and nowhere else.
 *
 * The model is text: an empty string is no time yet, never a midnight invented for it.
 */
function render(props: Record<string, unknown> = {}) {
  // Attached, because the picker is a popover: its panel renders outside the wrapper's own
  // tree, in the top layer the way the calendar popup does.
  return mount(AppTimeInput, {
    props: { modelValue: '09:30', ...props },
    global: { plugins: appPlugins() },
    attachTo: document.body
  })
}

afterEach(() => {
  document.body.innerHTML = ''
})

function root(wrapper: ReturnType<typeof render>) {
  return wrapper.find('[data-slot="time-input"]')
}

function segments(wrapper: ReturnType<typeof render>) {
  return root(wrapper)
    .findAll('[data-type]')
    .map((segment) => segment.attributes('data-type'))
    .filter((type) => type !== 'literal')
}

describe('AppTimeInput', () => {
  it('shows the time on a 24-hour clock at minute granularity', () => {
    const wrapper = render()

    expect(segments(wrapper)).toEqual(['hour', 'minute'])
    expect(root(wrapper).find('[data-type="dayPeriod"]').exists()).toBe(false)
    expect(root(wrapper).find('[data-type="hour"]').attributes('aria-valuetext')).toBe('09')
    expect(root(wrapper).find('[data-type="minute"]').attributes('aria-valuetext')).toBe('30')
  })

  it('publishes the typed time as HH:MM text', async () => {
    const wrapper = render()

    await root(wrapper).find('[data-type="hour"]').setValue('10')
    await flushPromises()

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['10:30'])
  })

  it('is empty, not midnight, when no time is set', () => {
    const wrapper = render({ modelValue: '' })

    // The part announces an unset segment as empty; it is never rendered as hour 00.
    expect(root(wrapper).find('[data-type="hour"]').attributes('aria-valuetext')).toBe('Empty')
  })

  it('exposes neither the locale nor the clock as a prop', () => {
    const props = Object.keys(AppTimeInput.props ?? {})

    expect(props).not.toContain('locale')
    expect(props).not.toContain('hourCycle')
    expect(props).not.toContain('granularity')
  })

  it('honours disabled', () => {
    const wrapper = render({ disabled: true })

    expect(root(wrapper).attributes('data-disabled')).not.toBeUndefined()
    expect(trigger(wrapper).attributes('disabled')).toBeDefined()
  })

  it('carries the clock trigger the calendar field carries, at the field end', () => {
    const wrapper = render()
    const button = trigger(wrapper)

    expect(button.classes()).toEqual(
      expect.arrayContaining(['app-button', 'app-button--ghost', 'app-time__trigger'])
    )
    expect(button.find('svg').exists()).toBe(true)
    expect(button.attributes('aria-label')).toBe('Choose a time, currently 09:30')
  })

  it('anchors the picker panel to the whole field, so it opens below the input', async () => {
    const wrapper = render()

    await trigger(wrapper).trigger('click')
    await flushPromises()

    // Anchored to the field root, not the clock trigger at its end: from the trigger the
    // panel would spill right of the input instead of opening below it.
    expect(wrapper.findComponent(PopoverContent).props('anchor')).toBe(
      wrapper.find('.app-time').element
    )
  })

  it('lets the reader pick the time from the clock, in 24-hour hours and minutes', async () => {
    const wrapper = render()

    await trigger(wrapper).trigger('click')
    await flushPromises()

    const documentBody = document.body
    const hours = optionsIn('Hour')
    const minutes = optionsIn('Minute')

    // Each column is a listbox on one tab stop, not a button per choice.
    expect(documentBody.querySelector('[aria-label="Hour"]')?.getAttribute('role')).toBe(
      'listbox'
    )
    expect(hours.filter((option) => option.getAttribute('tabindex') === '0')).toHaveLength(1)
    expect(minutes.filter((option) => option.getAttribute('tabindex') === '0')).toHaveLength(1)

    // All 24 hours and all 60 minutes; no AM/PM.
    expect(hours.map((option) => option.textContent?.trim())).toEqual(
      Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, '0'))
    )
    expect(minutes).toHaveLength(60)
    expect(documentBody.textContent).not.toContain('AM')

    // The current choice is marked, and focus opens on it in the hour column.
    expect(hours.find((option) => option.hasAttribute('data-selected'))?.textContent?.trim()).toBe(
      '09'
    )
    expect(
      minutes.find((option) => option.hasAttribute('data-selected'))?.textContent?.trim()
    ).toBe('30')
    expect(document.activeElement?.textContent?.trim()).toBe('09')

    optionIn('Hour', '14')?.click()
    await flushPromises()

    // The hour alone is not a time yet, and focus moves on to the minute column:
    // nothing is published until the minute completes it.
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(documentBody.querySelector('[aria-label="Hour"]')).not.toBeNull()
    expect(document.activeElement?.textContent?.trim()).toBe('30')

    optionIn('Minute', '05')?.click()
    await flushPromises()

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['14:05'])
  })

  it('publishes the already-shown minute when it is chosen after a new hour', async () => {
    const wrapper = render()

    await trigger(wrapper).trigger('click')
    await flushPromises()

    optionIn('Hour', '14')?.click()
    await flushPromises()

    // The hour alone is not a time yet.
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()

    // `30` is already the shown minute, so choosing it changes no selection: the press
    // itself must still complete the pick, with the hour just chosen retained.
    minutesOption('30')?.click()
    await flushPromises()

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['14:30'])
  })

  it('publishes the already-shown minute when Enter activates it after a new hour', async () => {
    const wrapper = render()

    await trigger(wrapper).trigger('click')
    await flushPromises()

    optionIn('Hour', '14')?.click()
    await flushPromises()

    minutesOption('30')?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
    )
    await flushPromises()

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['14:30'])
  })

  it('invents no half: from empty, one pick alone publishes nothing until the other completes it', async () => {
    const wrapper = render({ modelValue: '' })

    await trigger(wrapper).trigger('click')
    await flushPromises()

    expect(trigger(wrapper).attributes('aria-label')).toBe('Choose a time')

    // No hour chosen yet, and none is invented.
    optionIn('Minute', '07')?.click()
    await flushPromises()

    expect(wrapper.emitted('update:modelValue')).toBeUndefined()

    optionIn('Hour', '07')?.click()
    await flushPromises()

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['07:07'])
  })

  it('completes a pick from one half beside the half already set', async () => {
    const wrapper = render()

    await trigger(wrapper).trigger('click')
    await flushPromises()

    minutesOption('45')?.click()
    await flushPromises()

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['09:45'])
  })
})

function optionsIn(label: string): HTMLElement[] {
  return [
    ...document.body.querySelectorAll<HTMLElement>(
      `[aria-label="${label}"] [data-slot="listbox-item"]`
    )
  ]
}

function optionIn(label: string, value: string): HTMLElement | undefined {
  return optionsIn(label).find((option) => option.textContent?.trim() === value)
}

function minutesOption(value: string) {
  return optionIn('Minute', value)
}

function trigger(wrapper: ReturnType<typeof render>) {
  return wrapper.find('.app-time__trigger')
}

