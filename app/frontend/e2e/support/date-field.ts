import type { Locator, Page } from '@playwright/test'

/** The parts one `AppDateTimeField` carries: a date (day, month, year) and a time (hour, minute). */
export type DateSegment = 'day' | 'month' | 'year' | 'hour' | 'minute'

export type WallClock = Partial<Record<DateSegment, string>>

/**
 * Types a wall-clock value into an `AppDateTimeField`.
 *
 * The date half is a text input (`DatePickerInput`) read in `en-GB` order, so the typed
 * `DD/MM/YYYY` is filled whole and committed on Enter, as a reader leaving the field commits
 * it. The time half stays segmented ui-sdk inputs: each editable segment is a small `input`
 * carrying `data-type` with the segment's name, and typing the segment's own width moves focus
 * to the next one — clicking each segment first keeps that order explicit.
 */
export async function fillDateField(
  page: Page,
  field: Locator,
  value: WallClock
): Promise<void> {
  const { day, month, year, hour, minute } = value

  if (day !== undefined && month !== undefined && year !== undefined) {
    await field.locator('[data-slot="date-picker-input"]').fill(`${day}/${month}/${year}`)
    await page.keyboard.press('Enter')
  }

  for (const [segment, text] of [
    ['hour', hour],
    ['minute', minute]
  ] as const) {
    if (text === undefined) {
      continue
    }

    await field.locator(`[data-type="${segment}"]`).click()
    await page.keyboard.type(text)
  }
}

/**
 * Types a time into one `AppTimeInput` field (Settings' working hours and allowance slots),
 * segment by segment, as a reader would.
 */
export async function fillTimeField(field: Locator, hour: string, minute: string): Promise<void> {
  for (const [segment, text] of [
    ['hour', hour],
    ['minute', minute]
  ] as const) {
    await field.locator(`[data-type="${segment}"]`).click()
    await field.page().keyboard.type(text)
  }
}
