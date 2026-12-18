import { DatePicker } from '@ui-sdk/vue/date-picker'
import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { h } from 'vue'
import AppDateTimeField from '~/components/AppDateTimeField.vue'
import AppTimeInput from '~/components/AppTimeInput.vue'
import { appPlugins } from './support/app'

/**
 * AppDateTimeField's contract (#603): one field made of two controls. The date control is a
 * picker at day granularity — typed (committed on Enter or when the field is left) or chosen
 * from its calendar — writing
 * `YYYY-MM-DD`; the time control is at minute granularity on a 24-hour clock and writes `HH:MM`.
 * The wrapper joins them into the stored `YYYY-MM-DDTHH:MM` wall clock and keeps the time
 * already set when the date changes.
 *
 * The locale is the wrapper's own decision: `en-GB` puts the day first, and no prop exposes it.
 * The model is text, so no date library is imported and no machine zone can shift a date.
 */
function render(
  props: Record<string, unknown> = {},
  error: (() => ReturnType<typeof h>) | null = null
) {
  return mount(AppDateTimeField, {
    props: {
      label: 'Start',
      modelValue: '2026-11-02T14:30',
      ...props
    },
    slots: error === null ? {} : { error },
    global: { plugins: appPlugins() }
  })
}

function dateRoot(wrapper: ReturnType<typeof render>) {
  return wrapper.find('[data-slot="date-picker-input"]')
}

function dateText(wrapper: ReturnType<typeof render>) {
  return (dateRoot(wrapper).element as HTMLInputElement).value
}

function timeRoot(wrapper: ReturnType<typeof render>) {
  return wrapper.find('[data-slot="time-input"]')
}

function valueOf(root: ReturnType<typeof dateRoot>, type: string) {
  return root.find(`[data-type="${type}"]`).attributes('aria-valuetext')
}

/** The editable segments of one control, in the order the reader sees them. */
function segments(root: ReturnType<typeof dateRoot>) {
  return root
    .findAll('[data-type]')
    .map((segment) => segment.attributes('data-type'))
    .filter((type) => type !== 'literal')
}

describe('AppDateTimeField', () => {
  it('puts the day first, as en-GB writes a date', () => {
    const wrapper = render()

    expect(dateText(wrapper)).toBe('02/11/2026')
  })

  it('shows the time on a 24-hour clock at minute granularity', () => {
    const wrapper = render()

    expect(segments(timeRoot(wrapper))).toEqual(['hour', 'minute'])
    expect(wrapper.find('[data-type="dayPeriod"]').exists()).toBe(false)
  })

  it('exposes neither the locale nor the clock as a prop', () => {
    const props = Object.keys(AppDateTimeField.props ?? {})

    expect(props).not.toContain('locale')
    expect(props).not.toContain('hourCycle')
    expect(props).not.toContain('clock')
  })

  it('shows both halves of the wall clock it is given', () => {
    const wrapper = render()

    expect(dateText(wrapper)).toBe('02/11/2026')
    expect(valueOf(timeRoot(wrapper), 'hour')).toBe('14')
    expect(valueOf(timeRoot(wrapper), 'minute')).toBe('30')
  })

  it('is one field wired to both controls, with no shared id', async () => {
    const wrapper = render(
      { description: 'When it starts.', invalid: true },
      () => h('span', 'Enter a start.')
    )

    await flushPromises()

    const label = wrapper.find('label')
    const labelId = label.attributes('id')
    const roots = [dateRoot(wrapper), timeRoot(wrapper)]
    const ids = wrapper.findAll('[id]').map((element) => element.attributes('id'))
    const describedBy = wrapper.find('.app-field__error').attributes('id')
    const descriptionId = wrapper.find('.app-field__description').attributes('id')

    expect(new Set(ids).size).toBe(ids.length)
    // The label points at the date text, the field's first control.
    expect(label.attributes('for')).toBe(dateRoot(wrapper).attributes('id'))

    for (const root of roots) {
      expect(root.attributes('aria-labelledby')).toBe(labelId)
      expect(root.attributes('aria-describedby')).toContain(descriptionId)
      expect(root.attributes('aria-describedby')).toContain(describedBy)
    }
  })

  it('keeps the time already set when the date is typed', async () => {
    const wrapper = render()

    await dateRoot(wrapper).setValue('24/12/2026')
    await dateRoot(wrapper).trigger('keydown', { key: 'Enter' })
    await flushPromises()

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['2026-12-24T14:30'])
  })

  it('does not publish a date that cannot be read, and reports the field unreadable until it can', async () => {
    const wrapper = render()

    await dateRoot(wrapper).setValue('39/11/2026')
    await dateRoot(wrapper).trigger('keydown', { key: 'Enter' })
    await dateRoot(wrapper).trigger('focusout')
    await flushPromises()

    // The model keeps the last readable value, so validity is the only signal a form gets that
    // what is on screen cannot be saved over.
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(wrapper.emitted('update:readable')?.at(-1)).toEqual([false])
    expect(dateRoot(wrapper).attributes('aria-invalid')).toBe('true')

    // Changing the other half does not forgive the unreadable date: it is still on screen.
    wrapper.findComponent(AppTimeInput).vm.$emit('update:modelValue', '09:05')
    await flushPromises()

    expect(wrapper.emitted('update:readable')?.at(-1)).toEqual([false])

    await dateRoot(wrapper).setValue('24/12/2026')
    await dateRoot(wrapper).trigger('keydown', { key: 'Enter' })
    await flushPromises()

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['2026-12-24T09:05'])
    expect(wrapper.emitted('update:readable')?.at(-1)).toEqual([true])
    expect(dateRoot(wrapper).attributes('aria-invalid')).toBeUndefined()
  })

  it('keeps the date already set when the time is typed', async () => {
    const wrapper = render()

    await timeRoot(wrapper).find('[data-type="hour"]').setValue('09')
    await timeRoot(wrapper).find('[data-type="minute"]').setValue('05')

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['2026-11-02T09:05'])
  })

  it('publishes the joined value as the model', () => {
    const wrapper = render()

    expect(wrapper.props('modelValue')).toBe('2026-11-02T14:30')

    wrapper.findComponent(DatePicker).vm.$emit('update:value', '2026-12-24')
    wrapper.findComponent(AppTimeInput).vm.$emit('update:modelValue', '09:05')

    expect(wrapper.emitted('update:modelValue')).toEqual([
      ['2026-12-24T14:30'],
      ['2026-12-24T09:05']
    ])
  })

  it('carries the inline error the field wrapper uses', () => {
    const wrapper = render({ invalid: true }, () => h('span', 'Enter a start.'))

    const error = wrapper.find('.app-field__error')

    expect(wrapper.find('.app-field__label').text()).toBe('Start')
    expect(error.text()).toBe('Enter a start.')
    expect(error.attributes('id')).toBeTruthy()
    expect(dateRoot(wrapper).attributes('aria-invalid')).toBe('true')
    expect(timeRoot(wrapper).attributes('aria-invalid')).toBe('true')
  })

  it('keeps the message out of the field when the field is valid', () => {
    const wrapper = render({ invalid: false }, () => h('span', 'Enter a start.'))

    expect(wrapper.find('.app-field__error').exists()).toBe(false)
  })

  it('keeps the calendar trigger out of the date row flow, so the date box ends at its field end', () => {
    const wrapper = render()

    // The row wrapping the date text and its trigger is the trigger's positioning context:
    // the trigger sits absolutely inside the field's end (app.css), taking no part in the
    // row's flex layout, so the date text cannot grow past the field's end and over the
    // gap into the time box beside it.
    expect(dateRoot(wrapper).element.parentElement?.classList.contains('relative')).toBe(true)
  })

  it('offers a calendar beside the date text, opening on the selected month', async () => {
    const wrapper = render()

    const trigger = wrapper.find('[data-slot="date-picker-trigger"]')

    expect(trigger.exists()).toBe(true)

    await trigger.trigger('click')
    await flushPromises()

    const selected = wrapper.find('[data-slot="calendar-day"][data-selected]')

    expect(selected.exists()).toBe(true)
    expect(selected.attributes('data-value')).toBe('2026-11-02')
  })

  it('publishes the day picked from the calendar, keeping the time already set', async () => {
    const wrapper = render()

    await wrapper.find('[data-slot="date-picker-trigger"]').trigger('click')
    await flushPromises()
    await wrapper.find('[data-slot="calendar-day"][data-value="2026-11-24"]').trigger('click')
    await flushPromises()

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['2026-11-24T14:30'])
  })

  it('binds a day alone for the holiday list', async () => {
    const wrapper = render({ modelValue: '2026-01-06', granularity: 'day' })

    expect(timeRoot(wrapper).exists()).toBe(false)
    expect(dateText(wrapper)).toBe('06/01/2026')

    wrapper.findComponent(DatePicker).vm.$emit('update:value', '2026-12-24')
    wrapper.findComponent(DatePicker).vm.$emit('update:value', null)
    await flushPromises()

    // A day is the stored `YYYY-MM-DD`, never a wall clock with a midnight invented for it.
    expect(wrapper.emitted('update:modelValue')).toEqual([['2026-12-24'], ['']])
  })
})
