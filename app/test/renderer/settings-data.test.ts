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
  recording,
  success,
  type BridgeHandler
} from './support/mock-bridge'

/**
 * The data pane (#504, #612): the version, the update line, and the reset that returns the app to
 * its first run. Mounted through `App` so the reset is proved where it matters — the shell hands the
 * window back to the wizard the moment the store answers "due again".
 */
const DUE = success({ completed: false, completedAt: null })

type Wrapper = Awaited<ReturnType<typeof mount>>

async function mountDataScreen(
  answers: Parameters<typeof installMockBridge>[0] = {}
): Promise<Wrapper> {
  installMockBridge({
    'setup:status': () => SET_UP,
    'profile:get': () => success(PROFILE),
    'update:status': () =>
      success({ version: '1.3.0', staged: null, dismissed: false, enabled: true }),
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

describe('the update line', () => {
  it('names the running version and offers the check', async () => {
    const wrapper = await mountDataScreen()

    expect(wrapper.get('[data-test="update-version"]').text()).toBe('Version 1.3.0')
    expect(wrapper.get('[data-test="check-updates"]').text()).toBe('Check for updates')
    expect(wrapper.find('[data-test="update-staged"]').exists()).toBe(false)
  })

  it('names a staged build and offers the restart, even if the floating notice was dismissed', async () => {
    const restart = vi.fn<BridgeHandler>(() => success(undefined))
    const wrapper = await mountDataScreen({
      'update:status': () =>
        success({ version: '1.3.0', staged: '1.4.0', dismissed: true, enabled: true }),
      'update:restart': restart
    })

    expect(wrapper.get('[data-test="update-staged"]').text()).toBe('1.4.0 is ready')
    // The staged version is the status read's, not a notification this pane may have missed.
    expect(wrapper.find('[data-test="check-updates"]').exists()).toBe(false)

    await wrapper.get('[data-test="update-restart"]').trigger('click')
    await flushPromises()

    expect(restart).toHaveBeenCalledOnce()
  })

  it('offers the automatic-updates switch with the stored choice checked, and writes the new one', async () => {
    const setEnabled = recording(
      success({ version: '1.3.0', staged: null, dismissed: false, enabled: false })
    )
    const wrapper = await mountDataScreen({ 'update:setEnabled': setEnabled })

    const control = wrapper.get('[data-test="automatic-updates"]')
    const checked = control
      .findAll('[data-slot="segmented-control-item"]')
      .filter((item) => item.attributes('aria-checked') === 'true')

    expect(checked).toHaveLength(1)
    expect(checked[0]?.text()).toBe('On')

    const off = control
      .findAll('[data-slot="segmented-control-item"]')
      .find((item) => item.text() === 'Off')

    await off?.trigger('click')
    await flushPromises()

    expect(setEnabled).toHaveBeenCalledWith({ enabled: false })
  })

  it('offers no check while automatic updates are off, but still offers the restart of a staged build', async () => {
    const wrapper = await mountDataScreen({
      'update:status': () =>
        success({ version: '1.3.0', staged: '1.4.0', dismissed: false, enabled: false })
    })

    expect(wrapper.get('[data-test="update-off"]').text()).toBe('Automatic updates are off')
    expect(wrapper.find('[data-test="check-updates"]').exists()).toBe(false)
    expect(wrapper.get('[data-test="update-restart"]').text()).toContain('Restart to update')
  })

  it('says the version is the latest only once a check has answered', async () => {
    const check = vi.fn<BridgeHandler>(() => success({ kind: 'up-to-date', version: '1.3.0' }))
    const wrapper = await mountDataScreen({ 'update:check': check })

    expect(wrapper.find('[data-test="update-latest"]').exists()).toBe(false)

    await wrapper.get('[data-test="check-updates"]').trigger('click')
    await flushPromises()

    expect(check).toHaveBeenCalledOnce()
    expect(wrapper.get('[data-test="update-latest"]').text()).toBe('1.3.0 is the latest version')
  })

  it('prints a failed check inline, with the reason and the one way back', async () => {
    const wrapper = await mountDataScreen({
      'update:check': () =>
        success({ kind: 'failed', message: 'The update source could not be reached.' })
    })

    await wrapper.get('[data-test="check-updates"]').trigger('click')
    await flushPromises()

    const alert = wrapper.get('[data-test="update-error"]')

    expect(alert.text()).toContain('Could not check for updates.')
    expect(alert.text()).toContain('The update source could not be reached.')
    expect(alert.text()).toContain('Try again')
    // One way back: the failure's own `Try again`, not a second name beside it.
    expect(wrapper.find('[data-test="check-updates"]').exists()).toBe(false)
  })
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
