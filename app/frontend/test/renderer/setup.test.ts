import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import App from '~/App.vue'
import { appRoutes } from '~/router'
import { appPlugins } from './support/app'
import { HISTORY_PAGE, NOW, PROFILE } from './support/data'
import {
  SET_UP,
  failure,
  installMockBridge,
  recording,
  success,
  type BridgeHandler
} from './support/mock-bridge'

/**
 * The first run (#504), mounted through `App` because the whole of it is the shell's decision: the
 * wizard appears instead of the home screen, and each of its ways out — fresh setup, skip — ends with
 * `setup:complete` and the app in place of the wizard.
 */

/** A store the migrations just seeded: nothing recorded, nothing the user wrote. */
const DUE = success({ completed: false, completedAt: null })

const STAMP = '2026-01-05T14:00'

const RECORDED = success({ completed: true, completedAt: STAMP })

/** The screens behind the gate: what the home screen reads once the app, not the wizard, is shown. */
const APP_READS = {
  'clock:now': () => success(NOW),
  'onCallPeriods:list': () => success(HISTORY_PAGE)
}

type Wrapper = Awaited<ReturnType<typeof mount>>

/**
 * A store whose answer changes with the writes the wizard makes, the way the real one does: the record
 * is what the shell re-reads when a write settles, so a stub that keeps answering "due" would pass a
 * screen that closed the wizard on its own say-so.
 */
function storeAnswers() {
  const state = { completed: false }

  return {
    status: () => (state.completed ? RECORDED : DUE),
    complete: () => {
      state.completed = true

      return RECORDED
    }
  }
}

async function mountApp(): Promise<Wrapper> {
  const router = createRouter({ history: createMemoryHistory(), routes: appRoutes })

  await router.push('/')
  await router.isReady()

  const wrapper = mount(App, {
    global: { plugins: appPlugins([router]) },
    attachTo: document.body
  })

  await flushPromises()

  return wrapper
}

async function submit(wrapper: Wrapper): Promise<void> {
  await wrapper.get('form').trigger('submit')
  await flushPromises()
}

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('the first run', () => {
  it('shows the wizard instead of the home screen while setup is due', async () => {
    installMockBridge({ 'setup:status': () => DUE, ...APP_READS })

    const wrapper = await mountApp()

    expect(wrapper.text()).toContain('Welcome to Duty Tracker')
    expect(wrapper.get('[data-test="path-fresh"]').text()).toContain('Start from scratch')
    // No shell around an app that is not set up yet: no sidebar, and no empty home screen under it.
    expect(wrapper.find('.app-shell').exists()).toBe(false)
    expect(wrapper.find('.app-shell__sidebar').exists()).toBe(false)
    // The contract's geometry (#612): one 560 px column with the mark at its top, and no shell.
    expect(wrapper.find('.app-wizard__column').exists()).toBe(true)
    expect(wrapper.find('.app-wizard__column .app-lockup').exists()).toBe(true)

    // The band is reserved so the window can still be dragged, and it holds no control.
    const band = wrapper.get('[data-test="setup-band"]')

    expect(band.text()).toBe('')
    expect(band.findAll('a, button, input, [tabindex]')).toHaveLength(0)
    expect(wrapper.text()).not.toContain('No on-call period yet')
  })

  it('shows the app when the store says setup is already behind it', async () => {
    installMockBridge({ 'setup:status': () => SET_UP, ...APP_READS })

    const wrapper = await mountApp()

    expect(wrapper.get('.app-shell__lockup').text()).toContain('Duty Tracker')
    expect(wrapper.find('[data-test="current-workspace"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="path-fresh"]').exists()).toBe(false)
  })

  it('records the setup with the shipped defaults when it is skipped', async () => {
    const store = storeAnswers()
    const complete = vi.fn<BridgeHandler>(store.complete)

    installMockBridge({ 'setup:status': store.status, 'setup:complete': complete, ...APP_READS })

    const wrapper = await mountApp()

    await wrapper.get('[data-test="skip"]').trigger('click')
    await flushPromises()

    // The seed is already a working default: the three base rates, the 72 allowance rows and
    // Mon–Fri 09:00–17:00. Skipping writes the record and nothing else.
    expect(complete).toHaveBeenCalledOnce()
    expect(wrapper.find('[data-test="path-fresh"]').exists()).toBe(false)
    expect(wrapper.get('.app-shell__lockup').text()).toContain('Duty Tracker')
  })

  it('sends the rate and the working days, then records the setup', async () => {
    const store = storeAnswers()
    const update = recording(success(PROFILE))
    const complete = vi.fn<BridgeHandler>(store.complete)

    installMockBridge({
      'setup:status': store.status,
      'setup:complete': complete,
      'profile:get': () => success(PROFILE),
      'profile:update': update,
      ...APP_READS
    })

    const wrapper = await mountApp()

    await wrapper.get('[data-test="choose-fresh"]').trigger('click')
    await flushPromises()

    // The days start as the stored ones, and only the rate is asked for.
    expect(wrapper.get('[data-test="day-MONDAY"]').attributes('aria-pressed')).toBe('true')

    await wrapper.get('[data-test="day-WEDNESDAY"]').trigger('click')
    await wrapper.get('[data-test="hourly-rate"]').setValue('42.5')
    await submit(wrapper)

    // The rate and the days are the answers; the window travels unchanged because `profile:update`
    // refuses a payload without it (the merge comes after the rules). The standby percentages and the
    // feed URL are the seed's, and the operation keeps them because the request omits them. The rate
    // goes as typed — the domain rounds it to the column's scale — which is what `/settings/profile`
    // sends too.
    expect(update).toHaveBeenCalledWith({
      workingDays: ['MONDAY', 'TUESDAY', 'THURSDAY', 'FRIDAY'],
      workStartTime: PROFILE.workStartTime,
      workEndTime: PROFILE.workEndTime,
      hourlyRate: '42.5'
    })
    expect(complete).toHaveBeenCalledOnce()
    expect(wrapper.get('.app-shell__lockup').text()).toContain('Duty Tracker')
  })

  it('stays on the wizard when the setup could not be recorded', async () => {
    const store = storeAnswers()

    installMockBridge({
      'setup:status': store.status,
      'setup:complete': () => failure('INTERNAL', 'the store could not be written'),
      ...APP_READS
    })

    const wrapper = await mountApp()

    await wrapper.get('[data-test="skip"]').trigger('click')
    await flushPromises()

    // A record that did not land must not show the app: the store still says the first run is due, and
    // the toast is the only thing that can explain a window that stayed put.
    expect(wrapper.find('[data-test="path-fresh"]').exists()).toBe(true)
    expect(wrapper.find('.app-shell').exists()).toBe(false)
  })

  it('does not finish the setup when the profile write is refused', async () => {
    // The write is the whole point of the step: a refusal that was toasted and swallowed must not read
    // as a saved profile, or the wizard would record a setup that never happened.
    const store = storeAnswers()
    const complete = vi.fn<BridgeHandler>(store.complete)

    installMockBridge({
      'setup:status': store.status,
      'setup:complete': complete,
      'profile:get': () => success(PROFILE),
      'profile:update': () => failure('INTERNAL', 'the profile could not be written'),
      ...APP_READS
    })

    const wrapper = await mountApp()

    await wrapper.get('[data-test="choose-fresh"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-test="hourly-rate"]').setValue('42.50')
    await submit(wrapper)
    await flushPromises()

    expect(complete).not.toHaveBeenCalled()
    expect(wrapper.find('[data-test="hourly-rate"]').exists()).toBe(true)
    expect(wrapper.find('.app-shell').exists()).toBe(false)
  })

  it('asks for the rate before it writes anything', async () => {
    const store = storeAnswers()
    const update = recording(success(PROFILE))

    installMockBridge({
      'setup:status': store.status,
      'profile:get': () => success(PROFILE),
      'profile:update': update,
      'setup:complete': vi.fn<BridgeHandler>(store.complete),
      ...APP_READS
    })

    const wrapper = await mountApp()

    await wrapper.get('[data-test="choose-fresh"]').trigger('click')
    await flushPromises()
    await submit(wrapper)

    expect(update).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Enter your hourly rate, such as 42.50.')
  })

  it('says so, and offers the read again, when the status cannot be read', async () => {
    installMockBridge({
      'setup:status': () => failure('INTERNAL', 'the store could not be read'),
      ...APP_READS
    })

    const wrapper = await mountApp()

    expect(wrapper.get('[data-test="setup-error"]').text()).toContain(
      'the store could not be read'
    )
    expect(wrapper.text()).toContain('Try again')
  })
})
