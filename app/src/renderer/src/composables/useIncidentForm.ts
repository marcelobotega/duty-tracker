import {
  computed,
  nextTick,
  ref,
  shallowRef,
  type ComputedRef,
  type Ref,
  type ShallowRef
} from 'vue'
import type { Incident } from '../../../contract/incident'
import type { OnCallPeriod } from '../../../contract/on-call-period'
import { fieldErrors as detailsOf } from '~/api'
import type { IncidentChange } from '~/queries/incidents'
import { minutePart } from '~/utils/dates'

export type IncidentFormMode = 'create' | 'edit'

export interface UseIncidentFormOptions {
  /** The incident an edit starts from; a create has none. */
  incident?: Incident | null
  /** The period whose window the incident has to stay inside. */
  period: OnCallPeriod
  /** The write itself: a log or an update, as the screen that opened the dialog decided. Rejects
   * when the operation refuses. */
  save: (values: IncidentChange) => Promise<void>
}

export interface UseIncidentFormResult {
  name: Ref<string>
  startDateTime: ShallowRef<string>
  endDateTime: ShallowRef<string>
  fieldErrors: Ref<Record<string, string>>
  /** Whether each date field's on-screen text can be read; bound from the fields. */
  readable: Ref<{ start: boolean; end: boolean }>
  /** The complaint each date field shows: a settled field error, else unreadable text. */
  startError: ComputedRef<string | undefined>
  endError: ComputedRef<string | undefined>
  saving: Ref<boolean>
  submit: () => Promise<void>
}

/**
 * The log and edit dialog's state and rules (#501). One composable for both modes, as the period
 * form is (#500), because the two differ only in where the initial values come from and in what the
 * caller's `save` does with them.
 *
 * The rules here mirror the domain's `validateIncidentFields` and `validateIncidentWindow` in the
 * order they apply them — a name, the end after the start, the window inside the period — with the
 * form's own wording, so a mistake is marked on the input that caused it. The domain answers the
 * same cases with `INVALID_INCIDENT`, a code that names no field, so the alternative would be a
 * toast that arrives after the dialog has already accepted the input. There is no "future" rule: a
 * window anywhere inside the period is valid, so no part of this form needs the clock.
 *
 * The operation's answer is what tells the two failures apart: a refusal that names fields
 * (`VALIDATION_FAILED`, or a domain refusal carrying `details`) is shown on those fields, and every
 * other refusal was toasted when the mutation settled, so the form stays as it was.
 */
export function useIncidentForm(options: UseIncidentFormOptions): UseIncidentFormResult {
  const name = ref(options.incident?.name ?? '')
  const startDateTime = shallowRef<string>(
    options.incident ? minutePart(options.incident.startDateTime) : ''
  )
  const endDateTime = shallowRef<string>(
    options.incident ? minutePart(options.incident.endDateTime) : ''
  )

  const fieldErrors = ref<Record<string, string>>({})
  const readable = ref({ start: true, end: true })
  const saving = ref(false)

  /** The period's window at the store's minute, inclusive at both ends, as the domain reads it. */
  const windowStart = minutePart(options.period.startDateTime)
  const windowEnd = minutePart(options.period.endDateTime)

  /** The form's rules, in one pass. A field keeps the first complaint it earns. */
  function localErrors(start: string, end: string): Record<string, string> {
    const errors: Record<string, string> = {}

    if (name.value.trim() === '') {
      errors.name = 'Enter the incident’s name.'
    }

    if (start === '') {
      errors.startDateTime = 'Choose the start date and time.'
    }

    if (end === '') {
      errors.endDateTime = 'Choose the end date and time.'
    }

    if (start === '' || end === '') {
      return errors
    }

    if (!readable.value.start) {
      errors.startDateTime ??= 'Enter a valid start date and time.'
    }

    if (!readable.value.end) {
      errors.endDateTime ??= 'Enter a valid end date and time.'
    }

    if (end <= start) {
      errors.endDateTime ??= 'The end must be after the start.'
    }

    if (start < windowStart || start > windowEnd) {
      errors.startDateTime ??= 'The start must stay inside the on-call period.'
    }

    if (end < windowStart || end > windowEnd) {
      errors.endDateTime ??= 'The end must stay inside the on-call period.'
    }

    return errors
  }

  async function submit(): Promise<void> {
    if (saving.value) {
      return
    }

    // The fields sample the picker's verdict a tick on, twice (`AppDateTimeField`), and a press
    // on the footer lands right after leaving the field, in the same beat. Let that sampling
    // settle before the rules read it, or text that cannot be read would submit the stale model
    // it never replaced.
    await nextTick()
    await nextTick()

    const start = startDateTime.value
    const end = endDateTime.value
    const errors = localErrors(start, end)

    fieldErrors.value = errors

    if (Object.keys(errors).length > 0) {
      return
    }

    saving.value = true

    try {
      await options.save({ name: name.value.trim(), startDateTime: start, endDateTime: end })
    } catch (error) {
      // A failure that names fields belongs on the inputs; anything else was toasted when the
      // mutation settled and leaves the dialog open for a retry.
      fieldErrors.value = detailsOf(error)
    } finally {
      saving.value = false
    }
  }

  const startError = computed(
    () =>
      fieldErrors.value.startDateTime ??
      (readable.value.start ? undefined : 'Enter a valid start date and time.')
  )
  const endError = computed(
    () =>
      fieldErrors.value.endDateTime ??
      (readable.value.end ? undefined : 'Enter a valid end date and time.')
  )

  return {
    name,
    startDateTime,
    endDateTime,
    fieldErrors,
    readable,
    startError,
    endError,
    saving,
    submit
  }
}
