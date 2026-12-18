import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import App from '~/App.vue'
import { appRoutes } from '~/router'
import { appPlugins } from './support/app'
import { PROFILE } from './support/data'
import {
  SET_UP,
  failure,
  installMockBridge,
  success,
  type BridgeHandler
} from './support/mock-bridge'

/**
 * The data pane (#504): the reset that returns the app to its first run. Mounted through `App` so
 * the reset is proved where it matters — the shell hands the window back to the wizard the moment
 * the store answers "due again".
 */
const DUE = success({ completed: false, completedAt: null })

type Wrapper = Awaited<ReturnType<typeof mount>>

async function mountDataScreen(
  answers: Parameters<typeof installMockBridge>[0] = {}
): Promise<Wrapper> {
  installMockBridge({
    'setup:status': () => SET_UP,
    'profile:get': () => success(PROFILE),
    ...answers
  })

  const router = createRouter({ history: createMemoryHistory(), routes: appRoutes })

  await router.push('/settings/data')
  await router.isReady()

  const wrapper = mount(App, {
    global: { plugins: appPlugins([router]) },
    attachTo: document.body
  })

  await flushPromises()

  return wrapper
}

/** A modal renders outside the page, so its body is read from the document. */
function inModal(selector: string): HTMLElement | null {
  return document.body.querySelector(selector)
}

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('the data screen', () => {
  it('offers the reset after the first run', async () => {
    const wrapper = await mountDataScreen()
    const text = wrapper.text()

    expect(text).toContain('Start over')
    expect(wrapper.find('[data-test="ask-reset"]').exists()).toBe(true)
    // The wizard is gone: this is the permanent home of the reset, not a first-run step.
    expect(wrapper.find('[data-test="path-fresh"]').exists()).toBe(false)
  })

  it('keeps the confirmation open, and the app whole, when the reset is refused', async () => {
    const wrapper = await mountDataScreen({
      'setup:reset': () => failure('INTERNAL', 'the store could not be reset')
    })

    await wrapper.get('[data-test="ask-reset"]').trigger('click')
    await flushPromises()

    inModal('[data-test="confirm-reset"]')?.click()
    await flushPromises()

    // Nothing was emptied, so the wizard is not due and the dialog waits for another try.
    expect(wrapper.find('[data-test="path-fresh"]').exists()).toBe(false)
    expect(document.body.textContent).toContain('Delete everything and start over')
    await vi.waitFor(() => expect(document.body.textContent).toContain('The app could not be reset'))
  })

  it('resets the app behind a confirmation and hands the window back to the wizard', async () => {
    // The store's answer changes with the reset, because that is what the shell re-reads: the screen
    // must not be the thing that decides the wizard is due again.
    let due = false

    const reset = vi.fn<BridgeHandler>(() => {
      due = true

      return DUE
    })

    const wrapper = await mountDataScreen({
      'setup:status': () => (due ? DUE : SET_UP),
      'setup:reset': reset
    })

    await wrapper.get('[data-test="ask-reset"]').trigger('click')
    await flushPromises()

    // Nothing is deleted until the confirmation names what goes: there is no undo.
    expect(document.body.textContent).toContain('Reset this app?')
    expect(reset).not.toHaveBeenCalled()

    inModal('[data-test="confirm-reset"]')?.click()
    await flushPromises()

    expect(reset).toHaveBeenCalledOnce()
    await vi.waitFor(() =>
      expect(wrapper.get('[data-test="path-fresh"]').text()).toContain('Start from scratch')
    )

    await vi.waitFor(() => expect(document.body.textContent).toContain('The app was reset'))
  })
})
