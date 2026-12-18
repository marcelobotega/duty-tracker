import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import App from '~/App.vue'
import { usePeriodSheet } from '~/composables/usePeriodSheet'
import { appRoutes } from '~/router'
import { appPlugins } from './support/app'
import { HISTORY_PAGE, NOW, PERIOD } from './support/data'
import {
  SET_UP,
  installMockBridge,
  recording,
  success,
  type BridgeHandler
} from './support/mock-bridge'

/**
 * The period sheet (#609): `New` and `Edit` are one surface, mounted through the shell the way the
 * window mounts it. The date fields name `en-GB` and the 24-hour clock themselves: the shell has no
 * locale provider (#608), so a sheet mounted without it must still answer in `dd/mm/yyyy`.
 */
async function mountApp(path: string) {
  const router = createRouter({ history: createMemoryHistory(), routes: appRoutes })

  await router.push(path)
  await router.isReady()

  const wrapper = mount(App, {
    global: { plugins: appPlugins([router]) },
    attachTo: document.body
  })

  await flushPromises()

  return { wrapper, router }
}

enableAutoUnmount(afterEach)

/** The sheet's own element: the part renders it as a popover in the top layer. */
function sheet() {
  return document.querySelector<HTMLElement>('[data-slot="dialog-content"]')
}

async function openSheet(path: string, label: string) {
  const host = await mountApp(path)
  const control = host.wrapper.findAll('button').find((button) => button.text() === label)

  expect(control).toBeDefined()
  await control?.trigger('click')
  await flushPromises()

  return host
}

function answerPeriods(extra: Record<string, BridgeHandler> = {}) {
  return {
    'setup:status': () => SET_UP,
    'clock:now': () => success(NOW),
    'onCallPeriods:list': () => success(HISTORY_PAGE),
    'onCallPeriods:get': () => success(PERIOD),
    'onCallPeriods:update': () => success({ ...PERIOD, endDateTime: '2026-01-12T15:00:00' }),
    'onCallPeriods:replaceHolidays': () => success(PERIOD.holidays),
    'onCallPeriods:delete': () => success(null),
    'incidents:list': () => success({ content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 }),
    ...extra
  }
}

/** The ledger row's `Edit…`, reached through the row's own menu (#611). */
async function openRowEdit(wrapper: Awaited<ReturnType<typeof mountApp>>['wrapper']) {
  const trigger = wrapper
    .findAll('[data-slot="menu-trigger"]')
    .find((button) => button.attributes('aria-label')?.includes('5 Jan 2026 14:00'))

  expect(trigger).toBeDefined()
  await trigger?.trigger('click')
  await flushPromises()

  const item = [...document.body.querySelectorAll<HTMLElement>('[data-slot="menu-item"]')].find(
    (candidate) => candidate.textContent?.trim() === 'Edit…'
  )

  expect(item).toBeDefined()
  item?.click()
  await flushPromises()
}

afterEach(() => {
  // The sheet's state belongs to the window, so a suite that leaves it open leaves it open for the
  // next mount; closing is the reset.
  usePeriodSheet().close()
  vi.unstubAllGlobals()
})

describe('the period sheet', () => {
  it('renders the create form with two minute-precision date fields in dd/mm/yyyy', async () => {
    installMockBridge(answerPeriods())

    await openSheet('/periods', 'New period')

    const text = sheet()?.textContent ?? ''

    expect(sheet()?.querySelector('.app-dialog__title')?.textContent).toBe('New on-call period')
    expect(text).toContain('Start')
    expect(text).toContain('End')
    // The two range fields carry a time as well as the day; the holiday date is a day alone.
    expect(sheet()?.querySelectorAll('[data-slot="date-picker-input"]')).toHaveLength(3)
    expect(sheet()?.querySelectorAll('[data-slot="time-input"]')).toHaveLength(2)
    expect(text).toContain('Create period')
    expect(text).toContain('Cancel')
  })

  it('renders the edit form from the stored period, holidays included', async () => {
    installMockBridge(answerPeriods())

    await openSheet(`/oncall/${PERIOD.id}`, 'Edit')

    const text = sheet()?.textContent ?? ''

    expect(sheet()?.querySelector('.app-dialog__title')?.textContent).toBe('Edit on-call period')
    expect(text).toContain('06/01/2026')
    expect(text).toContain('07/01/2026')
    expect(text).toContain('Delete…')
    expect(text).toContain('Save changes')

    // The holiday names are input values, so they are read off the inputs rather than the text.
    const values = [...(sheet()?.querySelectorAll('input') ?? [])].map(
      (input) => (input as HTMLInputElement).value
    )

    expect(values).toContain('Epiphany')
    expect(values).toContain('Company day')
  })

  it('names the missing ends when Create is pressed on an empty form, instead of holding save disabled in silence', async () => {
    const create = recording(success(PERIOD))

    installMockBridge(answerPeriods({ 'onCallPeriods:create': create }))

    await openSheet('/periods', 'New period')

    const save = sheet()?.querySelector<HTMLButtonElement>('[data-test="period-save"]')

    expect(save?.disabled).toBe(false)

    save?.click()
    await flushPromises()

    expect(sheet()).not.toBeNull()
    expect(sheet()?.textContent).toContain('Choose the start date and time.')
    expect(sheet()?.textContent).toContain('Choose the end date and time.')
    expect(create).not.toHaveBeenCalled()
  })

  it('puts Delete apart at the start of the footer, with Cancel a bordered button like the rest', async () => {
    installMockBridge(answerPeriods())

    await openSheet(`/oncall/${PERIOD.id}`, 'Edit')

    const footer = sheet()?.querySelector('.app-dialog__footer')
    const buttons = [...(footer?.querySelectorAll('button') ?? [])]

    expect(buttons.map((button) => button.textContent?.trim())).toEqual([
      'Delete…',
      'Cancel',
      'Save changes'
    ])
    expect(buttons[0]?.classList.contains('app-period-sheet__delete')).toBe(true)
    // One height, and Cancel bordered secondary rather than ghost.
    for (const button of buttons) {
      expect(button.classList.contains('app-button--compact')).toBe(false)
    }
    expect(buttons[1]?.classList.contains('app-button--secondary')).toBe(true)
    expect(buttons[2]?.classList.contains('app-button--primary')).toBe(true)
  })

  it('refuses to save while the start holds a date that cannot be read, though the model still holds the old one', async () => {
    const update = recording(success({ ...PERIOD, endDateTime: '2026-01-12T15:00:00' }))

    installMockBridge(answerPeriods({ 'onCallPeriods:update': update }))

    await openSheet(`/oncall/${PERIOD.id}`, 'Edit')

    const start = sheet()?.querySelector<HTMLInputElement>(
      '[data-test="period-start"] [data-slot="date-picker-input"]'
    )
    const save = sheet()?.querySelector<HTMLButtonElement>('[data-test="period-save"]')

    expect(start).toBeDefined()
    expect(save?.disabled).toBe(false)

    start!.value = '39/11/2026'
    start!.dispatchEvent(new Event('input', { bubbles: true }))
    start!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    // Leaving the field is what a press on Save does first, in the same beat; the verdict is
    // read then, and the stored start the model still holds must not be saved over the text.
    start!.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    save?.click()
    await flushPromises()

    expect(sheet()).not.toBeNull()
    expect(sheet()?.textContent).toContain('Enter a valid start date and time.')
    expect(update).not.toHaveBeenCalled()
  })

  it('closes on Cancel without writing anything', async () => {
    installMockBridge(answerPeriods())

    await openSheet('/periods', 'New period')

    const cancel = [...(sheet()?.querySelectorAll('button') ?? [])].find(
      (button) => button.textContent?.trim() === 'Cancel'
    )

    cancel?.click()
    await flushPromises()

    expect(sheet()).toBeNull()
  })

  it('leaves the ledger in place when an inline edit is saved', async () => {
    installMockBridge(answerPeriods())

    const { wrapper, router } = await mountApp('/periods')

    await openRowEdit(wrapper)

    ;(sheet()?.querySelector('[data-test="period-save"]') as HTMLElement | null)?.click()
    await flushPromises()

    // The edit was asked for by the ledger, so the ledger is where the reader stays.
    expect(router.currentRoute.value.path).toBe('/periods')
    expect(sheet()).toBeNull()
  })

  it('reloads the ledger after a delete from the sheet', async () => {
    let deletions = 0

    installMockBridge(
      answerPeriods({
        'onCallPeriods:list': () => {
          const page = deletions === 0
            ? HISTORY_PAGE
            : {
                ...HISTORY_PAGE,
                content: (HISTORY_PAGE.content ?? []).filter((period) => period.id !== PERIOD.id),
                totalElements: HISTORY_PAGE.totalElements - 1
              }

          return success(page)
        },
        'onCallPeriods:delete': () => {
          deletions++

          return success(null)
        }
      })
    )

    const { wrapper, router } = await mountApp('/periods')

    await openRowEdit(wrapper)

    ;(sheet()?.querySelector('[data-test="period-delete"]') as HTMLElement | null)?.click()
    await flushPromises()

    ;(document.body.querySelector('[data-test="period-delete-confirm"]') as HTMLElement | null)
      ?.click()
    await flushPromises()

    // The sheet closes, the reader stays on the ledger, and the accumulated page drops the row.
    expect(sheet()).toBeNull()
    expect(router.currentRoute.value.path).toBe('/periods')
    expect(deletions).toBe(1)
    expect(wrapper.find('a[href="/oncall/1"]').exists()).toBe(false)
  })
})
