import { ref, type Ref } from 'vue'
import {
  DAYS_OF_WEEK,
  type DayOfWeek,
  type EngineerProfile,
  type EngineerProfileInput
} from '~/contract/profile'
import { fieldErrors as detailsOf } from '~/api'
import { exactDecimalText, isDecimalText } from '~/utils/decimal'
import { toggleWorkingDay } from '~/utils/working-days'

/**
 * The wizard's fresh-setup step (#504): an hourly rate and the working days, which is all a first run
 * has to ask for. The operation keeps every value this request omits, so the standby percentages and
 * the feed URL stay as the seed wrote them, and the 75-row rate table the app ships with is not
 * something the screen offers to write. The work window is the exception: `profile:update` validates
 * the payload before merging it, which refuses a missing
 * `workStartTime`/`workEndTime` — the merge that keeps omitted values happens after the rules. So the
 * stored window travels with the request, unchanged and unedited.
 *
 * This deliberately does not reuse `useProfileForm`. That form edits the whole profile and sends all of
 * it, because `/settings/profile` is where every field lives; this step asks two questions, and a form
 * that carried the other five would be sending values nobody looked at. The one rule they share — a
 * decimal rounded to the column's scale — is `utils/decimal.ts`.
 *
 * What is checked here is only what cannot leave the window: a rate that is not a number, and an empty
 * set of working days. The domain's own rules — a rate at or below one, and everything else — come back
 * from the operation as `details` and land on the input they name.
 */
export interface UseFreshSetupOptions {
  /** The profile the step starts from: the seeded one, or whatever the store holds. */
  profile: EngineerProfile
  /** The write: `profile:update`, whose refusals name fields. */
  save: (input: EngineerProfileInput) => Promise<void>
}

export interface UseFreshSetupResult {
  hourlyRate: Ref<string>
  workingDays: Ref<DayOfWeek[]>
  fieldErrors: Ref<Record<string, string>>
  saving: Ref<boolean>
  toggleDay: (day: DayOfWeek) => void
  /**
   * True only when the profile was written, which is the wizard's cue to record the setup. A refusal
   * resolves false: `save` rethrows what it caught, so a refusal can never read as a saved profile.
   */
  submit: () => Promise<boolean>
}

export function useFreshSetup(options: UseFreshSetupOptions): UseFreshSetupResult {
  // Empty rather than the seeded value: the seed's rate is a placeholder (`1.00`, the domain's floor),
  // and a first run that could be finished by pressing a button without reading it would ask nothing.
  const hourlyRate = ref('')
  const workingDays = ref<DayOfWeek[]>(
    DAYS_OF_WEEK.filter((day) => options.profile.workingDays?.includes(day) === true)
  )
  const fieldErrors = ref<Record<string, string>>({})
  const saving = ref(false)

  function toggleDay(day: DayOfWeek): void {
    workingDays.value = toggleWorkingDay(workingDays.value, day)
  }

  function build(): EngineerProfileInput | null {
    const errors: Record<string, string> = {}

    if (!isDecimalText(hourlyRate.value.trim())) {
      errors.hourlyRate = 'Enter your hourly rate, such as 42.50.'
    }

    if (workingDays.value.length === 0) {
      errors.workingDays = 'Choose at least one working day.'
    }

    fieldErrors.value = errors

    if (Object.keys(errors).length > 0) {
      return null
    }

    return {
      workingDays: DAYS_OF_WEEK.filter((day) => workingDays.value.includes(day)),
      workStartTime: options.profile.workStartTime,
      workEndTime: options.profile.workEndTime,
      hourlyRate: exactDecimalText(hourlyRate.value)
    }
  }

  async function submit(): Promise<boolean> {
    if (saving.value) {
      return false
    }

    const request = build()

    if (request === null) {
      return false
    }

    saving.value = true
    fieldErrors.value = {}

    try {
      await options.save(request)

      return true
    } catch (error) {
      // The operation named a field, so it belongs on that input; every other refusal was toasted
      // when the mutation settled.
      fieldErrors.value = { ...detailsOf(error) }

      return false
    } finally {
      saving.value = false
    }
  }

  return { hourlyRate, workingDays, fieldErrors, saving, toggleDay, submit }
}
