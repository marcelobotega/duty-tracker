import { supportsTopLayer } from '@ui-sdk/core'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@ui-sdk/vue/popover'
import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { h } from 'vue'

/**
 * The environment guard: without `test/renderer/support/environment.ts` the capability check answers
 * `false` and the popup takes a path the window never runs. The native behaviour itself is
 * `test/browser/`'s to prove, against a real Chromium. The popover needs no Pinia, query cache or
 * theme, so it mounts
 * without `support/app.ts`.
 */
describe('a ui-sdk popup in the renderer test DOM', () => {
  it('takes the top layer path and opens its content when the trigger is pressed', async () => {
    expect(supportsTopLayer()).toBe(true)

    const wrapper = mount(Popover, {
      attachTo: document.body,
      slots: {
        default: () => [
          h(PopoverTrigger, null, () => 'Details'),
          h(PopoverContent, null, () => [h(PopoverTitle, null, () => 'Project details')])
        ]
      }
    })

    expect(document.querySelector('[popover]')).toBeNull()

    await wrapper.get('button').trigger('click')
    await flushPromises()

    expect(document.querySelector('[popover]')?.textContent).toContain('Project details')

    wrapper.unmount()
  })
})
