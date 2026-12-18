import { ref, type Ref } from 'vue'
import type {
  CompensationRateInput,
  OvertimeDayType
} from '~/contract/compensation-rate'
import { fieldErrors as detailsOf, isApiError, messageForError } from '~/api'
import {
  DAY_TYPE_LABELS,
  parseRatePercentage,
  PERCENTAGE_COMPLAINT,
  rateLabel,
  type SlotDraft
} from '~/utils/compensation'

/**
 * The allowance table's add form (#503). The table's cells edit a percentage; a cell the table has
 * no row for is added here, and the create is the one operation that can hit the table's unique
 * index — a second row for the same day type and slot.
 *
 * The screen's own rule is the percentage range `utils/compensation` clamps to; everything else the
 * operation decides. A refusal that names a field (`VALIDATION_FAILED`, or the domain refusing the
 * percentage) is shown on that input. The duplicate names none, so the form says it in its own words
 * — the day type and the slot the person just filled in — because the operation's message spells
 * the same thing as an enum and a column value, and this is where a reader is looking.
 */

const DUPLICATE = 'DUPLICATE_COMPENSATION_RATE'

export interface UseAllowanceSlotFormOptions {
  /** The write: `compensationRates:create`, as the page decided. Rejects when it refuses. */
  save: (input: CompensationRateInput) => Promise<void>
}

export interface UseAllowanceSlotFormResult {
  overtimeDayType: Ref<OvertimeDayType>
  timeFrom: Ref<string>
  timeTo: Ref<string>
  percentage: Ref<string>
  fieldErrors: Ref<Record<string, string>>
  /** A refusal the form has to print itself, because it names no input. */
  formError: Ref<string | null>
  saving: Ref<boolean>
  /** Fills the slot from a missing cell, so the add sheet starts from the row it was clicked on. */
  fill: (draft: SlotDraft) => void
  /** Empties the form, so a slot the table is missing entirely starts from nothing. */
  clear: () => void
  /** Answers whether the write landed; a refusal keeps the sheet and its complaints up. */
  submit: () => Promise<boolean>
}

export function useAllowanceSlotForm(
  options: UseAllowanceSlotFormOptions
): UseAllowanceSlotFormResult {
  const overtimeDayType = ref<OvertimeDayType>('WEEKDAY')
  const timeFrom = ref('')
  const timeTo = ref('')
  const percentage = ref('')

  const fieldErrors = ref<Record<string, string>>({})
  const formError = ref<string | null>(null)
  const saving = ref(false)

  function fill(draft: SlotDraft): void {
    // A create in flight has already built its request: filling the form now would change the slot
    // under it, so a refusal would print the duplicate for a slot the person did not ask for.
    if (saving.value) {
      return
    }

    overtimeDayType.value = draft.overtimeDayType
    timeFrom.value = draft.timeFrom
    timeTo.value = draft.timeTo
    fieldErrors.value = {}
    formError.value = null
  }

  function reset(): void {
    timeFrom.value = ''
    timeTo.value = ''
    percentage.value = ''
    fieldErrors.value = {}
    formError.value = null
  }

  function build(): CompensationRateInput | null {
    const errors: Record<string, string> = {}
    const text = percentage.value.trim()
    const stored = parseRatePercentage(text)

    if (timeFrom.value === '') {
      errors.timeFrom = 'Choose the slot’s start.'
    }

    if (timeTo.value === '') {
      errors.timeTo = 'Choose the slot’s end.'
    }

    if (stored === null) {
      errors.percentage = PERCENTAGE_COMPLAINT
    }

    fieldErrors.value = errors
    formError.value = null

    if (Object.keys(errors).length > 0 || stored === null) {
      return null
    }

    return {
      overtimeDayType: overtimeDayType.value,
      label: rateLabel(overtimeDayType.value, timeFrom.value, timeTo.value),
      timeFrom: timeFrom.value,
      timeTo: timeTo.value,
      percentage: stored
    }
  }

  /** The duplicate, in the screen's words: what was asked for is already in the table. */
  function duplicateComplaint(): string {
    return (
      `A ${DAY_TYPE_LABELS[overtimeDayType.value]} slot from ${timeFrom.value} to ` +
      `${timeTo.value} is already in the table.`
    )
  }

  async function submit(): Promise<boolean> {
    if (saving.value) {
      return false
    }

    const input = build()

    if (input === null) {
      return false
    }

    saving.value = true

    try {
      await options.save(input)
      reset()

      return true
    } catch (error) {
      const errors = detailsOf(error)

      fieldErrors.value = errors
      formError.value = null

      if (Object.keys(errors).length === 0) {
        formError.value =
          isApiError(error) && error.code === DUPLICATE
            ? duplicateComplaint()
            : messageForError(error)
      }

      return false
    } finally {
      saving.value = false
    }
  }

  return {
    overtimeDayType,
    timeFrom,
    timeTo,
    percentage,
    fieldErrors,
    formError,
    saving,
    fill,
    clear: reset,
    submit
  }
}
