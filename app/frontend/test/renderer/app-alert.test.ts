import { mount } from '@vue/test-utils'
import { h } from 'vue'
import { describe, expect, it } from 'vitest'
import AppAlert from '~/components/AppAlert.vue'
import { appPlugins } from './support/app'

/**
 * AppAlert's contract (#601): one message with a tone, a title and an optional description. The
 * tone is a name the stylesheet pairs with its ink; there is no automatic icon.
 */
function render(props: Record<string, unknown> = {}, actions = false) {
  return mount(AppAlert, {
    props: { tone: 'attention', title: 'The feed is stale', ...props },
    slots: actions ? { actions: () => h('button', 'Refresh') } : {},
    global: { plugins: appPlugins() }
  })
}

describe('AppAlert', () => {
  it('carries its tone as a name, not a colour', () => {
    for (const tone of ['ok', 'attention', 'err', 'neutral']) {
      const wrapper = render({ tone })

      expect(wrapper.classes()).toContain('app-alert')
      expect(wrapper.attributes('data-tone')).toBe(tone)
      expect(wrapper.attributes('style')).toBeUndefined()
      expect(wrapper.find('svg').exists()).toBe(false)
    }
  })

  it('shows the title and the optional description', () => {
    const wrapper = render({ description: 'The last read failed.' })

    expect(wrapper.find('.app-alert__title').text()).toBe('The feed is stale')
    expect(wrapper.find('.app-alert__description').text()).toBe('The last read failed.')
  })

  it('has no description line when none is given', () => {
    const wrapper = render()

    expect(wrapper.find('.app-alert__description').exists()).toBe(false)
  })

  it('leaves a place for actions', () => {
    const wrapper = render({}, true)

    expect(wrapper.find('.app-alert__actions').text()).toBe('Refresh')
  })

  it('has no action row when no action is given', () => {
    const wrapper = render()

    expect(wrapper.find('.app-alert__actions').exists()).toBe(false)
  })
})
