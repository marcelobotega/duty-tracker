import { Input } from '@ui-sdk/vue/input'
import { flushPromises, mount } from '@vue/test-utils'
import { h } from 'vue'
import { describe, expect, it } from 'vitest'
import AppField from '~/components/AppField.vue'
import { appPlugins } from './support/app'

/**
 * AppField's contract (#601): a real label for the control, a description that describes it, and
 * the inline error in the wrapper's own message style. The control is the default slot and the
 * message is `#error`; a screen never composes a field part itself.
 */
function render(
  props: Record<string, unknown> = {},
  error: string | null = null
) {
  return mount(AppField, {
    props: { label: 'Standby rate', name: 'standby-rate', ...props },
    slots: {
      default: () => h(Input, { modelValue: '50' }),
      ...(error === null ? {} : { error: () => h('span', error) })
    },
    global: { plugins: appPlugins() }
  })
}

describe('AppField', () => {
  it('labels the control through `<label for>` and the wrapper name', async () => {
    const wrapper = render()
    await flushPromises()
    const label = wrapper.find('label')
    const input = wrapper.find('input')

    expect(label.text()).toBe('Standby rate')
    expect(label.attributes('for')).toBe('standby-rate')
    expect(input.attributes('id')).toBe('standby-rate')
    expect(input.attributes('name')).toBe('standby-rate')
  })

  it('puts the id on the control inside a plain wrapping element, for a dressed control', async () => {
    const wrapper = mount(AppField, {
      props: { label: 'Hourly rate', name: 'hourly-rate' },
      slots: {
        default: () =>
          h('span', { class: 'prefix-control' }, [
            h('span', { class: 'prefix', 'aria-hidden': 'true' }, '€'),
            h('input', { type: 'text', value: '42.50' })
          ])
      },
      global: { plugins: appPlugins() }
    })
    await flushPromises()

    // The label names the input, not the dressing around it.
    expect(wrapper.find('label').attributes('for')).toBe('hourly-rate')
    expect(wrapper.find('input').attributes('id')).toBe('hourly-rate')
    expect(wrapper.find('.prefix-control').attributes('id')).toBeUndefined()
  })

  it('shows an optional description and links it to the control', () => {
    const wrapper = render({ description: 'A percentage of the hourly rate.' })
    const input = wrapper.find('input')
    const description = wrapper.find('.app-field__description')

    expect(description.text()).toBe('A percentage of the hourly rate.')
    expect(input.attributes('aria-describedby')).toContain(description.attributes('id'))
  })

  it('marks the control invalid and shows the inline message', () => {
    const wrapper = render({ invalid: true }, 'Enter a percentage.')
    const input = wrapper.find('input')
    const error = wrapper.find('.app-field__error')

    expect(input.attributes('aria-invalid')).toBe('true')
    expect(error.exists()).toBe(true)
    expect(error.text()).toBe('Enter a percentage.')
    expect(input.attributes('aria-describedby')).toContain(error.attributes('id'))
  })

  it('keeps the message out of the field when the field is valid', () => {
    const wrapper = render({ invalid: false }, 'Enter a percentage.')

    expect(wrapper.find('input').attributes('aria-invalid')).toBeUndefined()
    expect(wrapper.find('.app-field__error').exists()).toBe(false)
  })

  it('has no message element when no message is given', () => {
    const wrapper = render()

    expect(wrapper.find('.app-field__error').exists()).toBe(false)
  })
})
