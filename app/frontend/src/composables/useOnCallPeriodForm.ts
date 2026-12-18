import {
  computed,
  nextTick,
  ref,
  shallowRef,
  type ComputedRef,
  type Ref,
  type ShallowRef
} from 'vue'
import { useRouter } from 'vue-router'
import type { Holiday, OnCallPeriod } from '~/contract/on-call-period'
import { fieldErrors as detailsOf } from '~/api'
import { useCreateOnCallPeriod, useUpdateOnCallPeriod } from '~/queries/onCallPeriods'
import { useSaveHolidays } from '~/queries/holidays'
import { dayPart, minutePart } from '~/utils/dates'

export type PeriodFormMode = 'create' | 'edit'

export interface UseOnCallPeriodFormOptions {
  mode: PeriodFormMode
  /** The period an edit starts from; a create has none. */
  period?: OnCallPeriod | null
}

export interface UseOnCallPeriodFormResult {
  startDateTime: ShallowRef<string>
  endDateTime: ShallowRef<string>
  holidays: Ref<Holiday[]>
  newHolidayDate: ShallowRef<string>
  newHolidayName: Ref<string>
  customHolidayError: Ref<string | null>
  fieldErrors: Ref<Record<string, string>>
  /** Whether each date field's on-screen text can be read; bound from the fields. */
  readable: Ref<{ start: boolean; end: boolean; holiday: boolean }>
  /** The complaint each range field shows: a settled field error, else unreadable text. */
  startError: ComputedRef<string | undefined>
  endError: ComputedRef<string | undefined>
  /** The holiday date field's complaint, likewise. */
  holidayFieldError: ComputedRef<string | undefined>
  saving: Ref<boolean>
  addHoliday: () => void
  removeHoliday: (date: string) => void
  /** Lands the range and the holiday set; `false` is a refusal that stays on the form. */
  save: () => Promise<boolean>
}

/**
 * The create and edit form's state and rules (#500). Both screens share it because the two differ
 * only in where the initial values come from; the operations are the same pair, in the same order.
 *
 * Three things are deliberate. A field failure — the contract's `VALIDATION_FAILED` or a holiday
 * refusal, both of which carry `holidays.<index>.date` style paths — is kept here and shown on the
 * input or row that has to change; every other refusal was toasted when the mutation settled. A
 * created period's id is remembered, so a retry after a refused holiday set updates that period
 * instead of creating a second one. And the holiday set is replaced wholesale on every save, which
 * is what the operation is — but only the range is written when the range actually moved.
 */
export function useOnCallPeriodForm(
  options: UseOnCallPeriodFormOptions
): UseOnCallPeriodFormResult {
  const router = useRouter()

  const startDateTime = shallowRef<string>(
    options.period ? minutePart(options.period.startDateTime) : ''
  )
  const endDateTime = shallowRef<string>(
    options.period ? minutePart(options.period.endDateTime) : ''
  )
  const holidays = ref<Holiday[]>(
    (options.period?.holidays ?? []).map((holiday) => ({ ...holiday }))
  )

  const newHolidayDate = shallowRef<string>('')
  const newHolidayName = ref('')
  const customHolidayError = ref<string | null>(null)
  const fieldErrors = ref<Record<string, string>>({})
  // Unreadable text never reaches the model, so readability is bound in from the fields.
  const readable = ref({ start: true, end: true, holiday: true })
  const saving = ref(false)

  /** Set once a create has landed, so a retry saves the holidays of the period it already made. */
  const createdId = ref<number | null>(null)

  /**
   * The range the store holds, at the minute the inputs bind. A save that does not move it leaves the
   * stored text alone: a stored row can carry a sub-minute part (`2026-12-01T15:36:37.527185`) that
   * the minute-precision inputs cannot show, and rewriting it would erase it. The domain and the
   * store keep what they are given, so not writing is what preserves it.
   */
  let storedRange: { start: string; end: string } | null =
    options.period === undefined || options.period === null
      ? null
      : {
        start: minutePart(options.period.startDateTime),
        end: minutePart(options.period.endDateTime)
      }

  const { mutateAsync: createPeriod } = useCreateOnCallPeriod()
  const { mutateAsync: updatePeriod } = useUpdateOnCallPeriod()
  const { mutateAsync: saveHolidaysMutation } = useSaveHolidays()

  const periodId = computed(() => options.period?.id ?? null)

  function addHoliday(): void {
    customHolidayError.value = null

    const date = newHolidayDate.value

    if (!readable.value.holiday) {
      customHolidayError.value = 'Enter a valid date.'

      return
    }

    if (date === '') {
      customHolidayError.value = 'Choose the holiday date.'

      return
    }

    const range = selectedRange()

    if (range === null) {
      customHolidayError.value = 'Choose the period’s dates first.'

      return
    }

    if (date < dayPart(range.start) || date > dayPart(range.end)) {
      customHolidayError.value = 'The date must fall inside the on-call period.'

      return
    }

    if (holidays.value.some((holiday) => holiday.date === date)) {
      customHolidayError.value = 'A holiday on this date is already in the list.'

      return
    }

    holidays.value = [...holidays.value, { date, name: newHolidayName.value.trim() }].sort(
      (left, right) => left.date.localeCompare(right.date)
    )

    // The rows moved, so a complaint that named `holidays.<index>.date` now names another holiday.
    clearHolidayErrors()

    newHolidayDate.value = ''
    newHolidayName.value = ''
  }

  function removeHoliday(date: string): void {
    holidays.value = holidays.value.filter((holiday) => holiday.date !== date)
    clearHolidayErrors()
  }

  function selectedRange(): { start: string; end: string } | null {
    if (startDateTime.value === '' || endDateTime.value === '') {
      return null
    }

    return { start: startDateTime.value, end: endDateTime.value }
  }

  /** One range end's complaint: missing, unreadable, or nothing. */
  function rangeError(
    value: string,
    isReadable: boolean,
    emptyMessage: string,
    invalidMessage: string
  ): string | undefined {
    if (value === '') {
      return emptyMessage
    }

    return isReadable ? undefined : invalidMessage
  }

  /** The form's own rules (see `rangeError`), plus the end after the start. */
  function localErrors(range: { start: string; end: string } | null): Record<string, string> {
    const errors: Record<string, string> = {}
    const startError = rangeError(
      startDateTime.value,
      readable.value.start,
      'Choose the start date and time.',
      'Enter a valid start date and time.'
    )
    const endError = rangeError(
      endDateTime.value,
      readable.value.end,
      'Choose the end date and time.',
      'Enter a valid end date and time.'
    )

    if (startError !== undefined) {
      errors.startDateTime = startError
    }

    if (endError !== undefined) {
      errors.endDateTime = endError
    } else if (range !== null && readable.value.start && range.end <= range.start) {
      errors.endDateTime = 'The end must be after the start.'
    }

    return errors
  }

  const startError = computed(
    () => fieldErrors.value.startDateTime ?? (readable.value.start ? undefined : 'Enter a valid start date and time.')
  )
  const endError = computed(
    () => fieldErrors.value.endDateTime ?? (readable.value.end ? undefined : 'Enter a valid end date and time.')
  )
  const holidayFieldError = computed(
    () => customHolidayError.value ?? (readable.value.holiday ? undefined : 'Enter a valid date.')
  )

  async function save(): Promise<boolean> {
    if (saving.value) {
      return false
    }

    // The fields sample the picker's verdict a tick on, twice (`AppDateTimeField`), and a press
    // on the footer lands right after leaving the field, in the same beat. Let that sampling
    // settle before the rules read it, or text that cannot be read would submit the stale model
    // it never replaced.
    await nextTick()
    await nextTick()

    customHolidayError.value = null

    const range = selectedRange()
    const errors = localErrors(range)

    fieldErrors.value = errors

    if (Object.keys(errors).length > 0 || range === null) {
      return false
    }

    saving.value = true

    try {
      const id = await persistRange(range)

      await saveHolidaysMutation({ periodId: id, holidays: holidays.value })

      // A create opens the period it made; an edit stays where it was asked for — the ledger must
      // not turn into the workspace under the sheet that edited one of its rows.
      if (options.mode === 'create') {
        await router.push(`/oncall/${id}`)
      }

      return true
    } catch (error) {
      // A failure that names fields belongs on the inputs and rows; anything else was toasted when
      // the mutation settled and leaves the form as it is.
      fieldErrors.value = detailsOf(error)

      return false
    } finally {
      saving.value = false
    }
  }

  /** Creates the period once, then updates it: a retry must not leave a second period behind. */
  async function persistRange(range: { start: string; end: string }): Promise<number> {
    if (options.mode === 'create' && createdId.value === null) {
      const created = await createPeriod({ startDateTime: range.start, endDateTime: range.end })

      createdId.value = created.id
      storedRange = range

      return created.id
    }

    const id = createdId.value ?? periodId.value

    if (id === null) {
      throw new Error('the form has no period to update')
    }

    // Nothing moved: the holidays are the whole write, so the stored range — sub-minute part and
    // all — stays exactly as it was imported.
    if (storedRange !== null && storedRange.start === range.start && storedRange.end === range.end) {
      return id
    }

    await updatePeriod({ id, startDateTime: range.start, endDateTime: range.end })
    storedRange = range

    return id
  }

  /** A corrected range makes the holiday row complaints stale. */
  function clearHolidayErrors(): void {
    fieldErrors.value = Object.fromEntries(
      Object.entries(fieldErrors.value).filter(([field]) => !field.startsWith('holidays.'))
    )
  }

  return {
    startDateTime,
    endDateTime,
    holidays,
    newHolidayDate,
    newHolidayName,
    customHolidayError,
    fieldErrors,
    readable,
    startError,
    endError,
    holidayFieldError,
    saving,
    addHoliday,
    removeHoliday,
    save
  }
}

/** The error a holiday row shows for its date, if the last save named one. */
export function holidayDateError(
  fieldErrors: Record<string, string>,
  index: number
): string | undefined {
  return fieldErrors[`holidays.${index}.date`]
}

/** The same for the name, which the schema can refuse too. */
export function holidayNameError(
  fieldErrors: Record<string, string>,
  index: number
): string | undefined {
  return fieldErrors[`holidays.${index}.name`]
}

