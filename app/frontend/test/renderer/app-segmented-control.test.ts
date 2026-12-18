import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import AppSegmentedControl from '~/components/AppSegmentedControl.vue'
import { appPlugins } from './support/app'

const ITEMS = [
  { value: 'incidents', label: 'Incidents' },
  { value: 'earnings', label: 'Earnings' },
  { value: 'report', label: 'Report' }
] as const

function mountControl(value = 'incidents') {
  return mount(AppSegmentedControl, {
    props: { items: ITEMS, value, label: 'The period’s segments' },
    global: { plugins: appPlugins() }
  })
}

describe('AppSegmentedControl', () => {
  it('renders one named radio group with one choice checked', () => {
    const wrapper = mountControl()
    const control = wrapper.get('.app-segments')

    expect(control.attributes('role')).toBe('radiogroup')
    expect(control.attributes('aria-label')).toBe('The period’s segments')
    expect(wrapper.findAll('[data-slot="segmented-control-item"]')).toHaveLength(3)
    expect(wrapper.get('[data-slot="segmented-control-item"][data-checked]').text()).toBe(
      'Incidents'
    )
  })

  it('emits the chosen value once and leaves the checked choice quiet', async () => {
    const wrapper = mountControl()

    await wrapper.findAll('[data-slot="segmented-control-item"]')[1]?.trigger('click')
    await wrapper.findAll('[data-slot="segmented-control-item"]')[0]?.trigger('click')

    expect(wrapper.emitted('change')).toEqual([['earnings']])
  })
})
