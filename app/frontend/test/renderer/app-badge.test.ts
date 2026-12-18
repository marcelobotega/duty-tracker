import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import AppBadge from '~/components/AppBadge.vue'
import { appPlugins } from './support/app'

/**
 * AppBadge's contract (#601): a word and a tone. The word is what makes the state readable with the
 * colour removed, and the tone is a name rather than a colour prop.
 */
function render(props: Record<string, unknown> = {}, slot?: string) {
  return mount(AppBadge, {
    props: { tone: 'ok', label: 'Active', ...props },
    ...(slot === undefined ? {} : { slots: { default: slot } }),
    global: { plugins: appPlugins() }
  })
}

describe('AppBadge', () => {
  it('shows its label', () => {
    expect(render().text()).toBe('Active')
  })

  it('takes the label from the default slot as well', () => {
    expect(render({ label: undefined }, 'Capped at 15h').text()).toBe('Capped at 15h')
  })

  it('carries one of the four tones as a name', () => {
    for (const tone of ['ok', 'attention', 'err', 'neutral']) {
      expect(render({ tone }).attributes('data-tone')).toBe(tone)
    }
  })

  it('is a plain inline word, not a control', () => {
    const wrapper = render()

    expect(wrapper.element.tagName).toBe('SPAN')
    expect(wrapper.classes()).toContain('app-badge')
    expect(wrapper.attributes('role')).toBeUndefined()
  })
})
