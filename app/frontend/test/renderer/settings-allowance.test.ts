import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import App from '~/App.vue'
import type {
  CompensationRate,
  CompensationRateList,
  OvertimeDayType
} from '../../src/contract/compensation-rate'
import { WCA_URL } from '~/contract/links'
import { appRoutes } from '~/router'
import { rateLabel } from '~/utils/compensation'
import { appPlugins } from './support/app'
import { SET_UP, failure, installMockBridge, success } from './support/mock-bridge'

/**
 * The allowance pane (#503, #612): 24 slots by three day types, each cell editing its percentage,
 * and the add form a sheet rather than a panel under the table.
 *
 * The seeded table is built here rather than hand-written because the pane's claim is that it lists
 * all 72 cells, and a fixture that was a sample could not make that claim.
 */
function seedRates(): CompensationRate[] {
  const hours = Array.from({ length: 24 }, (_, hour) => hour)
  const rates: CompensationRate[] = []
  let id = 4

  for (const dayType of ['WEEKDAY', 'SATURDAY', 'SUNDAY_HOLIDAY'] as const) {
    for (const hour of hours) {
      const timeFrom = `${String(hour).padStart(2, '0')}:00`
      const timeTo = `${String((hour + 1) % 24).padStart(2, '0')}:00`

      rates.push({
        id: id++,
        rateCategory: 'OVERTIME_ALLOWANCE',
        overtimeDayType: dayType,
        label: rateLabel(dayType, timeFrom, timeTo),
        timeFrom,
        timeTo,
        percentage: `${percentageOf(dayType, hour).toFixed(4)}`
      })
    }
  }

  return rates
}

/** The seed's percentages: weekday 50/0/35/50 by hour, Saturday 50/75, Sunday 100 throughout. */
function percentageOf(dayType: OvertimeDayType, hour: number): number {
  if (dayType === 'SUNDAY_HOLIDAY') {
    return 100
  }

  if (dayType === 'SATURDAY') {
    return hour >= 22 ? 75 : 50
  }

  if (hour < 6 || hour >= 22) {
    return 50
  }

  return hour >= 18 ? 35 : 0
}

function page(content: readonly CompensationRate[]): CompensationRateList & { content: CompensationRate[] } {
  return {
    content: [...content],
    page: 0,
    size: 100,
    totalElements: content.length,
    totalPages: 1
  }
}

/** The id of the weekday cell for the slot starting at `timeFrom`. */
function weekdayId(rates: readonly CompensationRate[], timeFrom: string): number {
  const rate = rates.find(
    (candidate) =>
      candidate.overtimeDayType === 'WEEKDAY' && candidate.timeFrom === timeFrom
  )

  if (rate === undefined) {
    throw new Error(`the seed has no weekday slot at ${timeFrom}`)
  }

  return rate.id
}

async function mountAllowanceScreen(
  answers: Parameters<typeof installMockBridge>[0]
): Promise<Awaited<ReturnType<typeof mount>>> {
  installMockBridge({ 'setup:status': () => SET_UP, ...answers })

  const router = createRouter({ history: createMemoryHistory(), routes: appRoutes })

  await router.push('/settings/allowance')
  await router.isReady()

  const wrapper = mount(App, {
    global: { plugins: appPlugins([router]) },
    attachTo: document.body
  })

  await flushPromises()

  return wrapper
}

/** The sheet renders in the top layer, outside the mounted tree. */
function sheet(): HTMLElement | null {
  return document.body.querySelector('[data-slot="dialog-content"]')
}

function inSheet(selector: string): HTMLElement | null {
  return sheet()?.querySelector(selector) ?? null
}

/** A native input inside the sheet: v-model listens on the DOM's own `input` event. */
function fill(selector: string, value: string): void {
  const input = inSheet(selector)

  if (!(input instanceof HTMLInputElement)) {
    throw new Error(`the add sheet has no ${selector}`)
  }

  input.value = value
  input.dispatchEvent(new Event('input'))
}

/** Types a time into a time field's segments inside the sheet, as a reader would. */
function fillTime(selector: string, value: string): void {
  const root = inSheet(selector)
  const [hour, minute] = value.split(':')

  for (const [type, text] of [
    ['hour', hour],
    ['minute', minute]
  ] as const) {
    const segment = root?.querySelector(`[data-type="${type}"]`)

    if (!(segment instanceof HTMLInputElement)) {
      throw new Error(`the add sheet has no ${type} segment in ${selector}`)
    }

    segment.value = text ?? ''
    segment.dispatchEvent(new Event('input', { bubbles: true }))
  }
}

/** The `HH:MM` a time field inside the sheet shows, from its two segments. */
function timeOf(selector: string): string {
  const root = inSheet(selector)
  const hour = root?.querySelector('[data-type="hour"]')?.getAttribute('aria-valuetext')
  const minute = root?.querySelector('[data-type="minute"]')?.getAttribute('aria-valuetext')

  return `${hour}:${minute}`
}

function press(element: Element | null | undefined): void {
  if (!(element instanceof HTMLElement)) {
    throw new Error('the control is not in the document')
  }

  element.click()
}

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('the allowance pane', () => {
  const rates = seedRates()

  it('lists every slot the table holds, one row per slot and one cell per day type', async () => {
    const wrapper = await mountAllowanceScreen({
      'compensationRates:list': () => success(page(rates))
    })

    expect(wrapper.findAll('[data-test="allowance-table"] tbody tr')).toHaveLength(24)
    expect(wrapper.findAll('[data-test^="cell-"]')).toHaveLength(72)

    const text = wrapper.get('[data-test="allowance-table"]').text()

    expect(text).toContain('Time slot')
    expect(text).toContain('Monday to Friday')
    expect(text).toContain('Saturday')
    expect(text).toContain('Sunday / Holiday')
    expect(text).toContain('00:00–01:00')
    expect(text).toContain('23:00–00:00')

    // One slot's three percentages read side by side, and the column's padding is not printed.
    const firstSlot = wrapper.findAll('[data-test="allowance-table"] tbody tr')[0]!.text()

    expect(firstSlot).toContain('50%')
    expect(firstSlot).toContain('100%')
  })

  it('saves an edited percentage at the column’s scale and shows it after the refetch', async () => {
    let table = page(rates)
    const id = weekdayId(rates, '06:00')

    const wrapper = await mountAllowanceScreen({
      'compensationRates:list': () => success(table),
      'compensationRates:update': (payload) => {
        const edit = payload as { id: number, label: string, percentage: string }
        table = page(
          table.content.map((rate) =>
            rate.id === edit.id ? { ...rate, percentage: edit.percentage } : rate
          )
        )

        return success(table.content.find((rate) => rate.id === edit.id)!)
      }
    })

    expect(wrapper.get(`[data-test="cell-${id}"]`).text()).toBe('0%')

    await wrapper.get(`[data-test="cell-${id}"]`).trigger('click')
    await wrapper.get(`[data-test="edit-${id}"]`).setValue('25')
    await wrapper.get(`[data-test="edit-${id}"]`).trigger('keyup.enter')
    await flushPromises()

    // The percentage travels at the column's scale and keeps the row's label: an edit changes the
    // percentage, not what the row is.
    expect(table.content.find((rate) => rate.id === id)?.percentage).toBe('25.0000')
    await vi.waitFor(() => expect(wrapper.get(`[data-test="cell-${id}"]`).text()).toBe('25%'))
    await vi.waitFor(() => expect(document.body.textContent).toContain('Saved'))
  })

  it('cancels an edit on Escape without writing anything', async () => {
    const update = vi.fn(() => success(rates[0]!))
    const id = weekdayId(rates, '06:00')

    const wrapper = await mountAllowanceScreen({
      'compensationRates:list': () => success(page(rates)),
      'compensationRates:update': update
    })

    await wrapper.get(`[data-test="cell-${id}"]`).trigger('click')
    await wrapper.get(`[data-test="edit-${id}"]`).setValue('25')
    await wrapper.get(`[data-test="edit-${id}"]`).trigger('keydown.esc')
    await flushPromises()

    expect(update).not.toHaveBeenCalled()
    expect(wrapper.get(`[data-test="cell-${id}"]`).text()).toBe('0%')
  })

  it('keeps a refused percentage on the cell that sent it', async () => {
    const id = weekdayId(rates, '06:00')

    const wrapper = await mountAllowanceScreen({
      'compensationRates:list': () => success(page(rates)),
      'compensationRates:update': () =>
        failure('INVALID_COMPENSATION_RATE', 'percentage must be >= 0', [
          { field: 'percentage', message: 'percentage must be >= 0' }
        ])
    })

    await wrapper.get(`[data-test="cell-${id}"]`).trigger('click')
    await wrapper.get(`[data-test="edit-${id}"]`).setValue('25')
    await wrapper.get(`[data-test="edit-${id}"]`).trigger('keyup.enter')
    await flushPromises()

    expect(wrapper.get(`[data-test="cell-error-${id}"]`).text()).toBe('percentage must be >= 0')
    // The input stays open on the refused value, so a correction does not have to be retyped.
    expect((wrapper.get(`[data-test="edit-${id}"]`).element as HTMLInputElement).value).toBe('25')
  })

  it('adds a slot from the sheet and re-reads the table', async () => {
    const create = vi.fn(() => success(rates[0]!))
    let reads = 0

    const wrapper = await mountAllowanceScreen({
      'compensationRates:list': () => {
        reads++

        return success(page([]))
      },
      'compensationRates:create': create
    })

    // A table with no slots offers the first one; the sheet is where it is filled in.
    await wrapper.get('[data-test="no-slots"] button').trigger('click')
    await flushPromises()

    expect(sheet()?.querySelector('.app-dialog__title')?.textContent).toBe('Add an allowance slot')

    press(inSheet('[data-test="day-type-SATURDAY"]'))
    fillTime('#slot-time-from', '12:30')
    fillTime('#slot-time-to', '13:30')
    fill('#slot-percentage', '42')
    await flushPromises()

    press(inSheet('[data-test="add-slot"]'))
    await flushPromises()

    expect(create).toHaveBeenCalledWith({
      overtimeDayType: 'SATURDAY',
      label: 'Saturday 12:30-13:30',
      timeFrom: '12:30',
      timeTo: '13:30',
      percentage: '42.0000'
    })

    // The create answers one row, so the table is read again rather than patched; the sheet closes.
    await vi.waitFor(() => expect(reads).toBe(2))
    expect(sheet()).toBeNull()
  })

  it('prints the duplicate the unique index refuses inside the sheet', async () => {
    const wrapper = await mountAllowanceScreen({
      'compensationRates:list': () => success(page([])),
      'compensationRates:create': () =>
        failure(
          'DUPLICATE_COMPENSATION_RATE',
          'An OVERTIME_ALLOWANCE rate already exists for overtimeDayType=WEEKDAY timeFrom=06:00 timeTo=07:00'
        )
    })

    await wrapper.get('[data-test="no-slots"] button').trigger('click')
    await flushPromises()

    fillTime('#slot-time-from', '06:00')
    fillTime('#slot-time-to', '07:00')
    fill('#slot-percentage', '50')
    await flushPromises()

    press(inSheet('[data-test="add-slot"]'))
    await flushPromises()

    // The refusal names no field — it names the slot — so the sheet says it in the screen's words,
    // naming the slot the person just filled in rather than the operation's enum spelling of it.
    expect(inSheet('[data-test="slot-error"]')?.textContent?.trim()).toBe(
      'A Weekday slot from 06:00 to 07:00 is already in the table.'
    )
    expect((inSheet('#slot-percentage') as HTMLInputElement).value).toBe('50')
    // A refused create keeps the sheet, so the duplicate can be corrected into the slot that was
    // meant.
    expect(sheet()).not.toBeNull()
  })

  it('opens and closes a stored percentage the screen would not accept as a change', async () => {
    // A stored table can hold a value above the screen's range; the cell shows it, and leaving it
    // alone must not become a write or a complaint.
    const stored = rates.map((rate) =>
      rate.overtimeDayType === 'WEEKDAY' && rate.timeFrom === '06:00'
        ? { ...rate, percentage: '120.0000' }
        : rate
    )
    const update = vi.fn(() => success(stored[0]!))
    const id = weekdayId(stored, '06:00')

    const wrapper = await mountAllowanceScreen({
      'compensationRates:list': () => success(page(stored)),
      'compensationRates:update': update
    })

    expect(wrapper.get(`[data-test="cell-${id}"]`).text()).toBe('120%')

    await wrapper.get(`[data-test="cell-${id}"]`).trigger('click')
    await wrapper.get(`[data-test="edit-${id}"]`).trigger('keyup.enter')
    await flushPromises()

    expect(update).not.toHaveBeenCalled()
    expect(wrapper.find(`[data-test="cell-error-${id}"]`).exists()).toBe(false)
  })

  it('opens the WCA document through external:open rather than an anchor', async () => {
    const openExternal = vi.fn(() => success(undefined))
    const windowOpen = vi.spyOn(window, 'open').mockImplementation(() => null)

    const wrapper = await mountAllowanceScreen({
      'compensationRates:list': () => success(page(rates)),
      'external:open': openExternal
    })

    const link = wrapper.get('[data-test="wca-link"]')
    expect(link.element.tagName).toBe('BUTTON')
    expect(wrapper.find('a[target]').exists()).toBe(false)

    await link.trigger('click')
    await flushPromises()

    expect(openExternal).toHaveBeenCalledExactlyOnceWith({ url: WCA_URL })
    expect(windowOpen).not.toHaveBeenCalled()
  })

  it('keeps a half-filled slot and opens the sheet on the cell it is missing', async () => {
    const partial = rates.filter(
      (rate) => !(rate.overtimeDayType === 'WEEKDAY' && rate.timeFrom === '23:00')
    )
    const wrapper = await mountAllowanceScreen({
      'compensationRates:list': () => success(page(partial))
    })

    // The slot stays a row: hiding it would hide exactly the cell the sheet exists to fill.
    expect(wrapper.text()).toContain('23:00–00:00')

    await wrapper.get('[data-test="add-WEEKDAY-23:00"]').trigger('click')
    await flushPromises()

    expect(timeOf('#slot-time-from')).toBe('23:00')
    expect(timeOf('#slot-time-to')).toBe('00:00')
    expect(inSheet('[data-test="day-type-WEEKDAY"]')?.getAttribute('aria-pressed')).toBe('true')
  })
})
