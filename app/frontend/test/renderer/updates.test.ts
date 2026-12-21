import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import App from '~/App.vue'
import UpdateReadyBanner from '~/components/UpdateReadyBanner.vue'
import { useSidebar } from '~/composables/useSidebar'
import { useUpdateFeed } from '~/composables/useUpdates'
import type { Result } from '~/contract/result'
import { appRoutes } from '~/router'
import { toast } from '~/toast'
import { appPlugins } from './support/app'
import { emitUpdate } from './support/bridge'
import { HISTORY_PAGE, NOW, PROFILE, RATE_PAGE } from './support/data'
import { SET_UP, failure, installMockBridge, recording, success } from './support/mock-bridge'

const IDLE = {
  currentVersion: '1.0.0',
  state: 'idle',
  version: '',
  notes: '',
  error: '',
  automatic: true,
  written: 0,
  total: 0
}

const READY = {
  ...IDLE,
  state: 'ready',
  version: '1.2.0',
  notes: '## What changed\n\n- **Fix** crash\n- [Release](https://example.com/release)',
  written: 10,
  total: 10
}

const mounted: { unmount: () => void }[] = []

async function mountApp(
  path: string,
  answers: Parameters<typeof installMockBridge>[0] = {}
): Promise<Awaited<ReturnType<typeof mount>>> {
  installMockBridge({
    'setup:status': () => SET_UP,
    'clock:now': () => success(NOW),
    'onCallPeriods:list': () => success(HISTORY_PAGE),
    'profile:get': () => success(PROFILE),
    'compensationRates:list': () => success(RATE_PAGE),
    'theme:get': () => success({ preference: 'system' }),
    'updates:status': () => success(IDLE),
    ...answers
  })

  const router = createRouter({ history: createMemoryHistory(), routes: appRoutes })

  await router.push(path)
  await router.isReady()

  const wrapper = mount(App, {
    global: { plugins: appPlugins([router]) },
    attachTo: document.body
  })
  mounted.push(wrapper)

  await flushPromises()

  return wrapper
}

function button(label: string): HTMLElement | undefined {
  return [...document.body.querySelectorAll<HTMLElement>('button')].find(
    (candidate) => candidate.textContent?.trim() === label
  )
}

function dots(container: ParentNode = document.body): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>('[data-test="update-dot"]')]
}

afterEach(() => {
  for (const wrapper of mounted.splice(0)) {
    wrapper.unmount()
  }
  toast.queue.dismiss()
  useSidebar().reset()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
  window.localStorage.clear()
})

describe('the update-ready attention dot', () => {
  it('appears on the gear, the Updates menu row and the Settings nav row only while ready', async () => {
    const wrapper = await mountApp('/')

    expect(dots()).toHaveLength(0)

    emitUpdate(READY)
    await flushPromises()

    const trigger = wrapper.get('[data-test="settings-menu-trigger"]')
    expect(dots(trigger.element)).toHaveLength(1)

    await trigger.trigger('click')
    await flushPromises()
    expect(dots()).toHaveLength(2)
    const updatesRow = [...document.body.querySelectorAll<HTMLElement>('[data-slot="menu-item"]')]
      .find((item) => item.textContent?.trim() === 'Updates')
    expect(updatesRow).toBeDefined()
    expect(dots(updatesRow!)).toHaveLength(1)

    const router = wrapper.vm.$router as ReturnType<typeof createRouter>
    updatesRow?.click()
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('settings-updates')

    const nav = wrapper.get('nav[aria-label="Settings"]')
    expect(dots(nav.element)).toHaveLength(1)
    const navUpdates = [...nav.element.querySelectorAll('a')]
      .find((row) => row.textContent?.trim() === 'Updates')
    expect(dots(navUpdates!)).toHaveLength(1)

    emitUpdate({ ...IDLE, state: 'checking' })
    await flushPromises()
    expect(dots()).toHaveLength(0)
  })

  it.each(['checking', 'downloading', 'verifying', 'installing', 'up-to-date', 'error'])(
    'stays hidden while the state is %s',
    async (state) => {
      const wrapper = await mountApp('/')
      emitUpdate({ ...IDLE, state })
      await flushPromises()

      expect(dots(wrapper.element)).toHaveLength(0)
    }
  )
})

describe('the update banner', () => {
  it('shows once with Restart & Apply and Later, and keeps the dot after Later', async () => {
    const apply = recording(success(undefined))
    await mountApp('/', { 'updates:apply': apply })
    emitUpdate(READY)
    await flushPromises()

    expect(document.body.textContent).toContain('Update ready')
    expect(document.body.textContent).toContain('Version 1.2.0 is ready to install')
    expect(button('Restart & Apply')).toBeDefined()
    expect(button('Later')).toBeDefined()

    button('Later')?.click()
    await flushPromises()
    expect(document.body.textContent).not.toContain('Update ready')
    expect(dots()).toHaveLength(1)

    // One ready banner per renderer session: another ready snapshot does not bring it back.
    emitUpdate(READY)
    await flushPromises()
    expect(document.body.textContent).not.toContain('Update ready')

    emitUpdate(READY)
    await flushPromises()
    expect(apply).not.toHaveBeenCalled()
  })

  it('triggers Restart & Apply from its action', async () => {
    const apply = recording(success(undefined))
    await mountApp('/', { 'updates:apply': apply })
    emitUpdate(READY)
    await flushPromises()

    button('Restart & Apply')?.click()
    await flushPromises()

    expect(apply).toHaveBeenCalledTimes(1)
  })

  it('disables both actions and reads Restarting… while apply is in flight', async () => {
    let resolveApply!: (result: Result<unknown>) => void
    const pending = new Promise<Result<unknown>>((resolve) => {
      resolveApply = resolve
    })
    const apply = vi.fn(() => pending)
    await mountApp('/', { 'updates:status': () => success(READY), 'updates:apply': apply })

    button('Restart & Apply')?.click()
    await flushPromises()
    expect(apply).toHaveBeenCalledTimes(1)
    expect(button('Restarting…')?.hasAttribute('disabled')).toBe(true)
    expect(button('Later')?.hasAttribute('disabled')).toBe(true)

    resolveApply(success(undefined))
    await flushPromises()
    expect(button('Restart & Apply')?.hasAttribute('disabled')).toBe(false)
  })

  it('stays above the routed screen across destinations', async () => {
    const wrapper = await mountApp('/', { 'updates:status': () => success(READY) })
    const router = wrapper.vm.$router as ReturnType<typeof createRouter>

    expect(wrapper.find('[data-test="update-banner"]').exists()).toBe(true)

    await router.push('/periods')
    await flushPromises()
    expect(wrapper.find('[data-test="update-banner"]').exists()).toBe(true)

    await router.push('/settings/updates')
    await flushPromises()
    expect(wrapper.find('[data-test="update-banner"]').exists()).toBe(true)
  })

  it('appears from the status read on mount when already ready', async () => {
    await mountApp('/', { 'updates:status': () => success(READY) })

    expect(document.body.textContent).toContain('Update ready')
    expect(dots()).toHaveLength(1)
  })

  it('keeps a pushed ready status when an earlier status read resolves late', async () => {
    let resolveStatus!: (result: Result<unknown>) => void
    const pending = new Promise<Result<unknown>>((resolve) => {
      resolveStatus = resolve
    })
    await mountApp('/', { 'updates:status': () => pending })

    emitUpdate(READY)
    await flushPromises()
    expect(document.body.textContent).toContain('Update ready')
    expect(dots()).toHaveLength(1)

    resolveStatus(success(IDLE))
    await flushPromises()

    expect(document.body.textContent).toContain('Update ready')
    expect(dots()).toHaveLength(1)
  })

  it('turns manual-check notices into success and failure toasts', async () => {
    await mountApp('/')

    emitUpdate({ ...IDLE, state: 'up-to-date', notice: 'up-to-date' })
    await flushPromises()
    expect(document.body.textContent).toContain('Duty Tracker is up to date')

    toast.queue.dismiss()
    emitUpdate({
      ...IDLE,
      state: 'error',
      error: 'The update could not be downloaded.',
      notice: 'error'
    })
    await flushPromises()
    expect(document.body.textContent).toContain('The update check failed')
    expect(document.body.textContent).toContain('The update could not be downloaded.')
  })

  it('does not run or show anything during the first-run wizard', async () => {
    const status = recording(success(READY))
    await mountApp('/', {
      'setup:status': () => success({ completed: false, completedAt: null }),
      'updates:status': status
    })

    expect(status).not.toHaveBeenCalled()
    emitUpdate(READY)
    await flushPromises()
    expect(document.body.textContent).not.toContain('Update ready')
    expect(dots()).toHaveLength(0)
  })
})

describe('the update feed subscription', () => {
  it('shows the ready banner when the shell re-enters after a hidden status event even if the refresh fails', async () => {
    let current = IDLE
    let failRefresh = false
    installMockBridge({
      'updates:status': () => (failRefresh ? failure('INTERNAL', 'offline') : success(current))
    })
    const shellReady = ref(true)
    const Host = defineComponent({
      setup() {
        useUpdateFeed(shellReady)
        return () => h(UpdateReadyBanner)
      }
    })
    const wrapper = mount(Host, {
      global: { plugins: appPlugins() },
      attachTo: document.body
    })
    mounted.push(wrapper)
    await flushPromises()

    shellReady.value = false
    await flushPromises()
    current = READY
    emitUpdate(READY)
    await flushPromises()
    expect(document.body.textContent).not.toContain('Update ready')

    failRefresh = true
    shellReady.value = true
    await flushPromises()
    expect(document.body.textContent).toContain('Update ready')
  })
})

describe('the Updates pane', () => {
  it('shows the current version, switch, ready status, notes and apply action', async () => {
    const apply = recording(success(undefined))
    const external = recording(success(undefined))
    const wrapper = await mountApp('/settings/updates', {
      'updates:status': () => success(READY),
      'updates:apply': apply,
      'external:open': external
    })

    expect(wrapper.get('[data-test="current-version"]').text()).toBe('1.0.0')
    expect(wrapper.get('[data-test="automatic-updates"]').text()).toContain('On')
    expect(wrapper.get('[data-test="update-status"]').text()).toBe(
      'Version 1.2.0 is ready to install.'
    )
    const notes = wrapper.get('[data-test="release-notes"]')
    expect(notes.find('strong').text()).toBe('Fix')
    expect(notes.text()).toContain('Fix crash')

    const link = notes.get('a')
    expect(link.attributes('href')).toBe('https://example.com/release')
    await link.trigger('click')
    await flushPromises()
    expect(external).toHaveBeenCalledWith({ url: 'https://example.com/release' })

    await wrapper.get('[data-test="restart-apply"]').trigger('click')
    await flushPromises()
    expect(apply).toHaveBeenCalledTimes(1)

    // The dot stays while the update is ready, even after the pane was opened.
    expect(dots(wrapper.element).length).toBeGreaterThan(0)
  })

  it('shows progress and error states and disables Check now while a flow is active', async () => {
    const check = recording(success(undefined))
    const wrapper = await mountApp('/settings/updates', { 'updates:check': check })

    await wrapper.get('[data-test="check-now"]').trigger('click')
    await flushPromises()
    expect(check).toHaveBeenCalledTimes(1)

    emitUpdate({ ...IDLE, state: 'checking' })
    await flushPromises()
    expect(wrapper.get('[data-test="update-status"]').text()).toBe('Checking for updates…')
    expect(wrapper.get('[data-test="check-now"]').attributes('disabled')).toBeDefined()

    emitUpdate({ ...IDLE, state: 'downloading', written: 5, total: 10 })
    await flushPromises()
    expect(wrapper.get('[data-test="update-status"]').text()).toBe('Downloading update… 50%')

    emitUpdate({ ...IDLE, state: 'error', error: 'The update check failed.' })
    await flushPromises()
    expect(wrapper.text()).toContain('Update check failed')
    expect(wrapper.text()).toContain('The update check failed.')
    expect(wrapper.get('[data-test="check-now"]').attributes('disabled')).toBeUndefined()
  })

  it('describes the remaining phases and ignores clicks outside a note link', async () => {
    const external = recording(success(undefined))
    const wrapper = await mountApp('/settings/updates', {
      'updates:status': () => success(READY),
      'external:open': external
    })

    await wrapper.get('[data-test="release-notes"]').trigger('click')
    await flushPromises()
    expect(external).not.toHaveBeenCalled()

    emitUpdate({ ...READY, state: 'verifying' })
    await flushPromises()
    expect(wrapper.get('[data-test="update-status"]').text()).toBe('Verifying update…')

    emitUpdate({ ...READY, state: 'installing' })
    await flushPromises()
    expect(wrapper.get('[data-test="update-status"]').text()).toBe('Installing update…')

    emitUpdate({ ...IDLE, state: 'downloading', written: 5, total: 0 })
    await flushPromises()
    expect(wrapper.get('[data-test="update-status"]').text()).toBe('Downloading update…')

    emitUpdate({ ...IDLE, state: 'up-to-date' })
    await flushPromises()
    expect(wrapper.get('[data-test="update-status"]').text()).toBe('Duty Tracker is up to date.')
  })

  it('toasts when the check, the apply or the switch write fails', async () => {
    const wrapper = await mountApp('/settings/updates', {
      'updates:status': () => success(IDLE),
      'updates:check': () => failure('INTERNAL', 'offline'),
      'updates:apply': () => failure('INTERNAL', 'offline'),
      'updates:setAutomatic': () => failure('INTERNAL', 'offline')
    })

    await wrapper.get('[data-test="check-now"]').trigger('click')
    await flushPromises()
    expect(document.body.textContent).toContain('The update check failed')
    toast.queue.dismiss()

    emitUpdate(READY)
    await flushPromises()
    toast.queue.dismiss()

    await wrapper.get('[data-test="restart-apply"]').trigger('click')
    await flushPromises()
    expect(document.body.textContent).toContain('The update could not be restarted')
    toast.queue.dismiss()

    const off = wrapper
      .get('[data-test="automatic-updates"]')
      .findAll('[data-slot="segmented-control-item"]')
      .find((item) => item.text() === 'Off')
    await off?.trigger('click')
    await flushPromises()
    expect(document.body.textContent).toContain('The update setting could not be saved')
  })

  it('writes the automatic switch through updates:setAutomatic', async () => {
    const setAutomatic = recording(success({ automatic: false }))
    const wrapper = await mountApp('/settings/updates', { 'updates:setAutomatic': setAutomatic })
    const control = wrapper.get('[data-test="automatic-updates"]')
    expect(control.attributes('aria-label')).toBe('Automatically check for updates')
    expect(wrapper.text()).toContain('Automatically check for updates')
    expect(control.text()).toContain('On')

    const off = control
      .findAll('[data-slot="segmented-control-item"]')
      .find((item) => item.text() === 'Off')
    expect(off).toBeDefined()
    await off?.trigger('click')
    await flushPromises()

    expect(setAutomatic).toHaveBeenCalledWith({ automatic: false })
    expect(control.text()).toContain('Off')
  })
})
