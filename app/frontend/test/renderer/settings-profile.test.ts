import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import App from '~/App.vue'
import type { EngineerProfile } from '../../src/contract/profile'
import { appRoutes } from '~/router'
import { appPlugins } from './support/app'
import { PROFILE } from './support/data'
import { SET_UP, failure, installMockBridge, recording, success } from './support/mock-bridge'

/**
 * The profile pane (#503, #612), mounted through `App` so it renders in the destination a person
 * sees — the four-pane segment control, the `Appearance` control above the form, and the toaster
 * that confirms a save included. There is no save button: changes autosave (debounced), and the
 * `submit` helper below is the form's Enter flush, which lands the settled values at once.
 */
async function mountProfileScreen(
  answers: Parameters<typeof installMockBridge>[0] = {}
): Promise<Awaited<ReturnType<typeof mount>>> {
  installMockBridge({
    'setup:status': () => SET_UP,
    'profile:get': () => success(PROFILE),
    'theme:get': () => success({ preference: 'system' }),
    ...answers
  })

  const router = createRouter({ history: createMemoryHistory(), routes: appRoutes })

  await router.push('/settings/profile')
  await router.isReady()

  const wrapper = mount(App, {
    global: { plugins: appPlugins([router]) },
    attachTo: document.body
  })

  await flushPromises()

  return wrapper
}

function field(wrapper: Awaited<ReturnType<typeof mount>>, id: string) {
  return wrapper.get(`#${id}`)
}

/** The `HH:MM` a time field shows: its two segments' values, empty while either is unset. */
function timeText(wrapper: Awaited<ReturnType<typeof mount>>, id: string): string {
  const hour = field(wrapper, id).get('[data-type="hour"]').attributes('aria-valuetext')
  const minute = field(wrapper, id).get('[data-type="minute"]').attributes('aria-valuetext')

  return hour === undefined || hour === 'Empty' || minute === undefined || minute === 'Empty'
    ? ''
    : `${hour}:${minute}`
}

/** Types a time into a field's segments, as a reader would. */
async function fillTime(
  wrapper: Awaited<ReturnType<typeof mount>>,
  id: string,
  value: string
): Promise<void> {
  const [hour, minute] = value === '' ? ['', ''] : value.split(':')

  await field(wrapper, id).get('[data-type="hour"]').setValue(hour)
  await field(wrapper, id).get('[data-type="minute"]').setValue(minute)
  await flushPromises()
}

/** A modal renders outside the page, so its body is read from the document. */
function inModal(selector: string): HTMLElement | null {
  return document.body.querySelector(selector)
}

async function submit(wrapper: Awaited<ReturnType<typeof mount>>): Promise<void> {
  await wrapper.get('form').trigger('submit')
  await flushPromises()
}

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('the profile settings screen', () => {
  it('renders the stored profile into the form', async () => {
    const wrapper = await mountProfileScreen()

    expect(wrapper.text()).toContain('Appearance')
    expect(wrapper.text()).toContain('Working days')
    expect(wrapper.text()).toContain('Working hours')
    // No save button: the debounce is the save. The hourly rate carries its € prefix.
    expect(wrapper.find('[data-test="save-profile"]').exists()).toBe(false)
    expect(wrapper.get('.app-field__prefix').text()).toBe('€')
    expect(wrapper.text()).toContain('Standby hours compensation')

    // The time input edits minutes; the stored seconds are not shown and not lost (see below).
    expect(timeText(wrapper, 'work-start-time')).toBe('09:00')
    expect(timeText(wrapper, 'work-end-time')).toBe('17:00')
    expect((field(wrapper, 'hourly-rate').element as HTMLInputElement).value).toBe('1.00')
    expect((field(wrapper, 'standby-weekday-saturday').element as HTMLInputElement).value).toBe(
      '0.06700'
    )
    // The calendar feed URL left this form for the pane named after it (#612).
    expect(wrapper.find('#calendar-feed-url').exists()).toBe(false)

    for (const day of ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY']) {
      expect(wrapper.get(`[data-test="day-${day}"]`).attributes('aria-pressed')).toBe('true')
    }

    expect(wrapper.get('[data-test="day-SATURDAY"]').attributes('aria-pressed')).toBe('false')
  })

  it('sends every field on save, in calendar order, and confirms it landed', async () => {
    const update = recording(success(PROFILE))
    const wrapper = await mountProfileScreen({ 'profile:update': update })

    await wrapper.get('[data-test="day-WEDNESDAY"]').trigger('click')
    await wrapper.get('[data-test="day-SATURDAY"]').trigger('click')
    await field(wrapper, 'hourly-rate').setValue('42.50')
    await field(wrapper, 'standby-weekday-saturday').setValue('0.075')
    await field(wrapper, 'standby-sunday-holiday').setValue('0.09')
    await submit(wrapper)

    expect(update).toHaveBeenCalledWith({
      workingDays: ['MONDAY', 'TUESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'],
      workStartTime: '09:00:00',
      workEndTime: '17:00:00',
      hourlyRate: '42.50',
      standbyWeekdaySaturdayPercentage: '0.075',
      standbyWeekdaySundayHolidayPercentage: '0.09'
    })

    // The confirmation is the mutation's toast, rendered by the shell's toaster. Its body is a
    // lazily loaded component, so it arrives a tick after the save settles.
    await vi.waitFor(() => expect(document.body.textContent).toContain('Profile saved'))
  })

  it('autosaves a change without any submit', async () => {
    const update = recording(success(PROFILE))
    const wrapper = await mountProfileScreen({ 'profile:update': update })

    await field(wrapper, 'hourly-rate').setValue('42.50')

    await vi.waitFor(
      () => expect(update).toHaveBeenCalledWith(expect.objectContaining({ hourlyRate: '42.50' })),
      { timeout: 3000 }
    )
  })

  it('keeps the stored seconds of a window the form did not touch', async () => {
    const profile: EngineerProfile = { ...PROFILE, workStartTime: '09:00:05' }
    const update = recording(success(profile))
    const wrapper = await mountProfileScreen({
      'profile:get': () => success(profile),
      'profile:update': update
    })

    await submit(wrapper)

    // The input edits minutes, so a form that always wrote `HH:MM:00` would round a stored
    // profile's window by opening and saving the screen.
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ workStartTime: '09:00:05', workEndTime: '17:00:00' })
    )
  })

  it('keeps the seconds a save stored, not the ones the form started with', async () => {
    const profile: EngineerProfile = { ...PROFILE, workStartTime: '09:00:05' }
    const update = recording(success(profile))
    const wrapper = await mountProfileScreen({
      'profile:get': () => success(profile),
      'profile:update': update
    })

    await fillTime(wrapper, 'work-start-time', '10:00')
    await submit(wrapper)
    expect(update).toHaveBeenLastCalledWith(
      expect.objectContaining({ workStartTime: '10:00:00' })
    )

    // Back to a window whose minute the form has now stored itself: the seconds are the ones the
    // save above wrote, not the ones the form was mounted with.
    await fillTime(wrapper, 'work-start-time', '09:00')
    await submit(wrapper)
    expect(update).toHaveBeenLastCalledWith(
      expect.objectContaining({ workStartTime: '09:00:00' })
    )
  })

  it('refuses a blank time and a value that is not a number without sending anything', async () => {
    const update = recording(success(PROFILE))
    const wrapper = await mountProfileScreen({ 'profile:update': update })

    await fillTime(wrapper, 'work-start-time', '')
    await field(wrapper, 'hourly-rate').setValue('forty')
    await submit(wrapper)

    expect(wrapper.text()).toContain('Choose the start time.')
    expect(wrapper.text()).toContain('Enter a number, such as 42.50.')
    expect(update).not.toHaveBeenCalled()
  })

  it('shows a refusal the operation named on the input it named', async () => {
    const wrapper = await mountProfileScreen({
      'profile:update': () =>
        failure('INVALID_PROFILE', 'workEndTime must be after workStartTime', [
          { field: 'workEndTime', message: 'workEndTime must be after workStartTime' }
        ])
    })

    await fillTime(wrapper, 'work-start-time', '18:00')
    await fillTime(wrapper, 'work-end-time', '09:00')
    await submit(wrapper)

    expect(wrapper.text()).toContain('workEndTime must be after workStartTime')
    // A failure that names a field belongs to the form, not to a toast.
    expect(document.body.textContent).not.toContain('Failed to save profile')
  })

  it('asks before saving an hourly rate above 200, and saves it once confirmed', async () => {
    const update = recording(success(PROFILE))
    const wrapper = await mountProfileScreen({ 'profile:update': update })

    await field(wrapper, 'hourly-rate').setValue('250.00')
    await submit(wrapper)

    expect(update).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('High hourly rate')

    inModal('[data-test="confirm-high-rate"]')?.click()
    await flushPromises()

    expect(update).toHaveBeenCalledWith(expect.objectContaining({ hourlyRate: '250.00' }))
  })

  it('offers the appearance control with the stored preference checked', async () => {
    const wrapper = await mountProfileScreen({
      'theme:get': () => success({ preference: 'dark' })
    })

    const control = wrapper.get('[data-test="appearance"]')

    expect(control.attributes('aria-label')).toBe('Appearance')
    expect(control.text()).toContain('System')
    expect(control.text()).toContain('Light')
    expect(control.text()).toContain('Dark')

    const checked = control.findAll('[data-slot="segmented-control-item"]')
      .filter((item) => item.attributes('aria-checked') === 'true')

    expect(checked).toHaveLength(1)
    expect(checked[0]?.text()).toBe('Dark')
  })

  it('writes a chosen preference through the spine and switches the attribute, not a scheme', async () => {
    const set = recording(success({ preference: 'light' }))
    const wrapper = await mountProfileScreen({ 'theme:set': set })

    const light = wrapper.findAll('[data-slot="segmented-control-item"]')
      .find((item) => item.text() === 'Light')

    expect(light).toBeDefined()
    await light?.trigger('click')
    await flushPromises()

    expect(set).toHaveBeenCalledWith({ preference: 'light' })
    // The renderer writes the preference it was answered; `system` would stay `system`.
    expect(document.documentElement.getAttribute('data-color-scheme')).toBe('light')
  })
})
