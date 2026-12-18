import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import AppButton from '~/components/AppButton.vue'
import { appPlugins } from './support/app'

/**
 * AppButton's contract (#601): intent props, a label that never moves, `disabled` as the native
 * state, `loading` as busy, and a `to` that becomes a link rather than a button inside one. The
 * classes are asserted, not computed: the wrapper's look is app.css and is not imported yet.
 */
function router() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<p>home</p>' } },
      { path: '/periods', component: { template: '<p>periods</p>' } }
    ]
  })
}

function render(
  props: Record<string, unknown> = {},
  slot: string | null = 'Save changes',
  attrs: Record<string, string> = {}
) {
  const appRouter = router()

  const wrapper = mount(AppButton, {
    props,
    attrs,
    slots: slot === null ? {} : { default: slot },
    global: { plugins: appPlugins([appRouter]) }
  })

  return { wrapper, appRouter }
}

describe('AppButton', () => {
  it('is a secondary button of the default height when nothing says otherwise', () => {
    const { wrapper } = render()
    const button = wrapper.find('button')

    expect(button.exists()).toBe(true)
    expect(button.attributes('type')).toBe('button')
    expect(button.classes()).toEqual(
      expect.arrayContaining(['app-button', 'app-button--secondary'])
    )
    expect(button.classes()).not.toContain('app-button--compact')
  })

  it('takes the four intents and the two heights as names, and keeps its label', () => {
    for (const variant of ['primary', 'secondary', 'ghost', 'destructive']) {
      const { wrapper } = render({ variant })

      expect(wrapper.find('button').classes()).toContain(`app-button--${variant}`)
    }

    const { wrapper } = render({ size: 'compact' })

    expect(wrapper.find('button').classes()).toContain('app-button--compact')
    expect(wrapper.text()).toBe('Save changes')
  })

  it('is disabled through the native attribute, so a press does nothing', async () => {
    const { wrapper } = render({ disabled: true })
    const button = wrapper.find('button')

    expect(button.attributes('disabled')).toBeDefined()
    await button.trigger('click')

    expect(wrapper.emitted('click')).toBeUndefined()
  })

  it('is busy rather than disabled while loading: the label stays and the press is refused', async () => {
    const { wrapper } = render({ loading: true })
    const button = wrapper.find('button')

    expect(button.attributes('aria-busy')).toBe('true')
    expect(button.attributes('disabled')).toBeUndefined()
    expect(button.text()).toBe('Save changes')
    expect(button.find('svg').exists()).toBe(false)

    await button.trigger('click')

    expect(wrapper.emitted('click')).toBeUndefined()
  })

  it('leads with an icon from the vocabulary', () => {
    const { wrapper } = render({ icon: 'create' })

    expect(wrapper.find('svg').exists()).toBe(true)
    expect(wrapper.text()).toBe('Save changes')
  })

  it('infers the square icon shape from an icon, no text and an accessible name', () => {
    const { wrapper } = render({ icon: 'delete' }, null, { 'aria-label': 'Delete incident' })

    expect(wrapper.find('button').classes()).toContain('app-button--icon')
    expect(wrapper.find('button').attributes('aria-label')).toBe('Delete incident')
  })

  it('does not infer the square shape without an accessible name', () => {
    const { wrapper } = render({ icon: 'delete' }, null)

    expect(wrapper.find('button').classes()).not.toContain('app-button--icon')
  })

  it('emits a click while it is enabled', async () => {
    const { wrapper } = render()

    await wrapper.find('button').trigger('click')

    expect(wrapper.emitted('click')).toHaveLength(1)
  })

  it('renders a router link for `to`, never a button inside an anchor', async () => {
    const { wrapper } = render({ to: '/periods' }, 'All periods')
    const link = wrapper.find('a')

    expect(link.exists()).toBe(true)
    expect(link.attributes('href')).toBe('/periods')
    expect(wrapper.find('a button').exists()).toBe(false)
    expect(wrapper.find('a').text()).toBe('All periods')
  })

  it('does not navigate a disabled link', async () => {
    const { wrapper, appRouter } = render({ to: '/periods', disabled: true })

    await wrapper.find('a').trigger('click')
    await flushPromises()

    expect(wrapper.find('a').attributes('data-disabled')).toBeDefined()
    expect(appRouter.currentRoute.value.path).toBe('/')
  })

  it('does not navigate a loading link', async () => {
    const { wrapper, appRouter } = render({ to: '/periods', loading: true })

    await wrapper.find('a').trigger('click')
    await flushPromises()

    expect(wrapper.find('a').attributes('aria-busy')).toBe('true')
    expect(appRouter.currentRoute.value.path).toBe('/')
  })

  it('navigates an ordinary link', async () => {
    const { wrapper, appRouter } = render({ to: '/periods' })

    await wrapper.find('a').trigger('click')
    await flushPromises()

    expect(appRouter.currentRoute.value.path).toBe('/periods')
  })

  it('names an icon-only link through the aria-label it is given', () => {
    const { wrapper } = render({ icon: 'delete', to: '/periods' }, null, {
      'aria-label': 'Delete incident'
    })

    expect(wrapper.find('a').classes()).toContain('app-button--icon')
    expect(wrapper.find('a').attributes('aria-label')).toBe('Delete incident')
  })

  it('keeps the click handler it is given', async () => {
    const onClick = vi.fn()
    const { wrapper } = render({ onClick })

    await wrapper.find('button').trigger('click')

    expect(onClick).toHaveBeenCalledOnce()
  })
})
