import { ref } from 'vue'
import type { OnCallPeriod } from '~/contract/on-call-period'
import { useDeleteOnCallPeriod } from '~/queries/onCallPeriods'
import { periodListChanged } from './usePeriodListRevision'

export interface UseOnCallPeriodDeleteOptions {
  /** Runs after the delete landed: a list reloads itself, the detail screen navigates away. */
  onDeleted?: (period: OnCallPeriod) => void | Promise<void>
}

/**
 * The confirmation a period's delete always asks for (#500). The row that was deleted is kept until
 * the callback has run, because a list reloads and the detail screen navigates with it.
 */
export function useOnCallPeriodDelete(options: UseOnCallPeriodDeleteOptions = {}) {
  const { mutateAsync: deleteMutation, isLoading } = useDeleteOnCallPeriod()

  const open = ref(false)
  const period = ref<OnCallPeriod | null>(null)

  function request(target: OnCallPeriod): void {
    period.value = target
    open.value = true
  }

  function close(): void {
    open.value = false
    period.value = null
  }

  async function confirm(): Promise<void> {
    const target = period.value

    if (target === null) {
      return
    }

    try {
      await deleteMutation(target.id)
      close()
      // The pages a ledger has already accumulated still hold the row; this is what makes it reload.
      periodListChanged()
      await options.onDeleted?.(target)
    } catch {
      // The refusal was toasted by the mutation; the modal stays open for a retry.
    }
  }

  return { open, period, pending: isLoading, request, close, confirm }
}
