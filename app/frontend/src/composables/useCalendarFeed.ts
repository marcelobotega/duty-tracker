import { useQuery } from '@pinia/colada'
import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import type { CalendarFeedEvent } from '~/contract/calendar-feed'
import { useCreateIncident } from '~/queries/incidents'
import { calendarFeedPreviewQuery, useSyncCalendarFeed } from '~/queries/calendarFeed'
import { incidentFrom } from '~/utils/calendarFeed'

export interface UseCalendarFeedOptions {
  /**
   * Whether a feed URL is saved. The preview operation reads the profile itself, so the screen only
   * decides whether asking is worth a request; the moment a save lands, this flips true and Colada
   * fetches, which is what makes "enter a URL and see its events" one action.
   */
  enabled?: MaybeRefOrGetter<boolean>
  /** The period an event becomes an incident on; `null` until the current period is known. */
  onCallPeriodId?: MaybeRefOrGetter<number | null>
}

/**
 * The calendar-feed preview and its one write (#505): the two lists the operation answers, and the
 * event a person picks turned into an incident on the current period.
 *
 * The preview is a query and the incident is a mutation, so the component stays out of both caches:
 * a landed write toasts through `useCreateIncident` and marks the incident caches stale, and the
 * preview needs no invalidation because a new incident does not remove an event from the feed.
 */
export function useCalendarFeed(options: UseCalendarFeedOptions = {}) {
  const enabled = options.enabled ?? true

  const {
    state: previewState,
    data: preview,
    asyncStatus,
    refetch
  } = useQuery(() => ({
    ...calendarFeedPreviewQuery,
    enabled: toValue(enabled)
  }))

  const pending = computed(() => asyncStatus.value === 'loading')
  const error = computed(() => (previewState.value.error as Error | null) ?? null)

  const { mutateAsync, isLoading } = useCreateIncident()
  const { mutateAsync: syncFeed, isLoading: syncing } = useSyncCalendarFeed()

  /**
   * Logs the event against the current period. The mutation's own `onError` reports the refusal —
   * an event outside the period or overlapping an incident says so in a toast — so this only has to
   * stop the rejection from escaping a click handler.
   */
  async function logIncident(event: CalendarFeedEvent): Promise<void> {
    const periodId = options.onCallPeriodId === undefined ? null : toValue(options.onCallPeriodId)

    if (periodId === null) {
      return
    }

    try {
      await mutateAsync(incidentFrom(event, periodId))
    } catch {
      // Already toasted by the mutation; the event stays in the list so it can be tried again.
    }
  }

  /** A failed sync has already toasted; the preview still gets its own fresh answer. */
  async function refresh(): Promise<void> {
    try {
      await syncFeed()
    } catch {
      // The sync mutation reports its failure; refresh still re-reads for the inline preview state.
    }

    await refetch()
  }

  return {
    preview,
    pending,
    error,
    logging: isLoading,
    syncing,
    /** A button's click handler, so it cannot hand `refetch`'s argument position a `MouseEvent`. */
    refresh,
    logIncident
  }
}
