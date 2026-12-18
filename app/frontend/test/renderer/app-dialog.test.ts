import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { h } from 'vue'
import AppDialog from '~/components/AppDialog.vue'
import { appPlugins } from './support/app'

/**
 * AppDialog's contract (#602): a controlled sheet — `v-model:open` — carrying a title, a body and a
 * footer the caller fills with its own actions. The wrapper owns no button and no colour: the four
 * props are intent, and the surface is a class in `assets/css/app.css`.
 *
 * The native behaviours (the focus trap, the inert background, Escape, the backdrop, focus return)
 * come from the dialog part and are asserted in `test/browser/` against a real Chromium.
 * Here, through the stubs in `support/environment.ts`, the suite proves that the part mounts, takes
 * focus, reports a dismissal to `v-model:open`, and refuses one while `dismissible` is false.
 */
function render(
  props: Record<string, unknown> = {},
  slots: {
    body?: () => ReturnType<typeof h>
    footer?: () => ReturnType<typeof h>
  } = {}
) {
  const wrapper = mount(AppDialog, {
    attachTo: document.body,
    props: { open: false, title: 'New period', ...props },
    slots: {
      default: slots.body ?? (() => h('input', { 'aria-label': 'Start' })),
      ...(slots.footer ? { footer: slots.footer } : {})
    },
    global: { plugins: appPlugins() }
  })

  return wrapper
}

/** The sheet's own element: the part renders it as a popover in the top layer. */
function content() {
  return document.querySelector<HTMLElement>('[data-slot="dialog-content"]')
}

function backdrop() {
  return document.querySelector<HTMLElement>('[data-slot="dialog-backdrop"]')
}

function primary() {
  return h('button', { autofocus: true }, 'Save changes')
}

function pressBackdrop() {
  const part = backdrop()

  part?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
  part?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }))
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('AppDialog', () => {
  it('renders nothing while it is closed', async () => {
    const wrapper = render()

    await flushPromises()

    expect(content()).toBeNull()
    expect(backdrop()).toBeNull()

    wrapper.unmount()
  })

  it('opens on `open` with the title, the body and the footer it is given', async () => {
    const wrapper = render(
      { open: true },
      { footer: () => h('div', [primary(), h('button', 'Cancel')]) }
    )

    await flushPromises()

    expect(content()).not.toBeNull()
    expect(content()?.classList).toContain('app-dialog')
    expect(content()?.querySelector('.app-dialog__title')?.textContent).toBe('New period')
    expect(content()?.querySelector('input')?.getAttribute('aria-label')).toBe('Start')
    expect(content()?.querySelector('.app-dialog__footer')?.textContent).toContain('Save changes')

    wrapper.unmount()
  })

  it('closes when `open` turns false', async () => {
    const wrapper = render({ open: true })

    await flushPromises()
    await wrapper.setProps({ open: false })
    await flushPromises()

    expect(content()).toBeNull()

    wrapper.unmount()
  })

  it('starts focus on the primary control the caller marks', async () => {
    const wrapper = render({ open: true }, { footer: () => h('div', [primary()]) })

    await flushPromises()

    expect(document.activeElement?.textContent).toBe('Save changes')

    wrapper.unmount()
  })

  it('owns no button of its own', async () => {
    const wrapper = render({ open: true })

    await flushPromises()

    expect(content()?.querySelectorAll('button').length).toBe(0)
    expect(content()?.querySelector('.app-dialog__footer')).toBeNull()

    wrapper.unmount()
  })

  it('carries its two widths as names, not sizes', async () => {
    const wrapper = render({ open: true })

    await flushPromises()

    expect(content()?.getAttribute('data-size')).toBe('default')
    expect(content()?.style.width).toBe('')

    await wrapper.setProps({ size: 'compact' })

    expect(content()?.getAttribute('data-size')).toBe('compact')

    wrapper.unmount()
  })

  it('closes on Escape and on the backdrop when it is dismissible', async () => {
    const escape = render({ open: true })

    await flushPromises()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()

    expect(escape.emitted('update:open')).toEqual([[false]])
    escape.unmount()

    const press = render({ open: true })

    await flushPromises()
    pressBackdrop()
    await flushPromises()

    expect(press.emitted('update:open')).toEqual([[false]])
    press.unmount()
  })

  it('refuses both Escape and the backdrop while it is not dismissible', async () => {
    const wrapper = render({ open: true, dismissible: false }, { footer: () => h('div', primary()) })

    await flushPromises()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    pressBackdrop()
    await flushPromises()

    expect(wrapper.emitted('update:open')).toBeUndefined()
    expect(content()).not.toBeNull()
    expect(document.activeElement?.textContent).toBe('Save changes')

    wrapper.unmount()
  })
})
