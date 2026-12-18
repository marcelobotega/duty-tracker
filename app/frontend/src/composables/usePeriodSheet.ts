import { computed, ref } from 'vue'
import type { OnCallPeriod } from '~/contract/on-call-period'

/**
 * The period sheet's one state (#609). Creating and editing are the same sheet, so what differs is
 * one value: the period it starts from, and `null` means a create.
 *
 * It is module state, not a composable with a provider, because the window has one of these and two
 * unrelated places open it: the workspace's `?edit` flag and the `New period` command. A second
 * instance would be a second sheet on the same screen.
 */
const open = ref(false)
const period = ref<OnCallPeriod | null>(null)
/**
 * Whether an edit's save is in flight. The form owns the flag; this keeps it where the `⌘N` command
 * can see it before it replaces the period the sheet is saving.
 */
const savePending = ref(false)

export function usePeriodSheet() {
  const mode = computed<'create' | 'edit'>(() => (period.value === null ? 'create' : 'edit'))

  /**
   * The empty states' `Create on-call period`, and what the menu's `New period`/`⌘N` will call once
   * #614 wires the command: the sheet with no period to start from.
   */
  function openCreate(): void {
    period.value = null
    open.value = true
  }

  /**
   * `Edit`, a row's `Edit…` and `?edit`: the sheet starts from the period as it was read, holidays
   * included, because the form replaces the holiday set whole.
   */
  function openEdit(target: OnCallPeriod): void {
    period.value = target
    open.value = true
  }

  function close(): void {
    open.value = false
  }

  /** The sheet mirrors its form's `saving` here, so the command does not have to reach into it. */
  function setSavePending(pending: boolean): void {
    savePending.value = pending
  }

  return { open, period, mode, savePending, openCreate, openEdit, close, setSavePending }
}
