import { useQueryCache } from '@pinia/colada'
import { computed, onScopeDispose, ref, type ComputedRef, type Ref } from 'vue'
import { appCommandSchema } from '../../../contract/commands'
import { QUERY_KEYS } from '~/queries/keys'
import { useDismissForUpdate, useRestartForUpdate } from '~/queries/update'

export interface UpdateReady {
  /** The staged version, or `null` while no update is waiting. */
  readonly version: Ref<string | null>
  readonly restarting: ComputedRef<boolean>
  /** Ask main to swap the bundle and relaunch; the window goes away with the process. */
  restart(): Promise<void>
  /** Hide the floating notice for this launch, in every window, without touching the staged update. */
  dismiss(): void
}

/**
 * The window's side of the updater (#507). Main stages and verifies the bundle in the background and
 * sends `update-ready`; this turns that into the window's floating notice (#608). The notice is
 * the whole point of the check being quiet: a user with a half-filled form is never restarted under
 * it.
 */
export function useUpdateReady(): UpdateReady {
  const version = ref<string | null>(null)
  const { mutateAsync: restartForUpdate, isLoading } = useRestartForUpdate()
  const { mutateAsync: dismissForUpdate } = useDismissForUpdate()
  const queryCache = useQueryCache()

  const stop = window.api.commands.on((command) => {
    const parsed = appCommandSchema.safeParse(command)

    if (parsed.success && parsed.data.type === 'update-ready') {
      version.value = parsed.data.version
      // Settings → Data (#612) reads the same fact as a query. A check staged this build while the
      // pane was open, so its `1.4.0 is ready` line waits for the re-read rather than a notice it
      // may have dismissed.
      void queryCache.invalidateQueries({ key: QUERY_KEYS.update.root() })
    }

    if (parsed.success && parsed.data.type === 'update-dismissed') {
      // Dismissed in main (the restart dialog's Later, or another window), or dropped by the
      // launch recheck: hide here without asking again, and let Settings re-read the status it
      // may still be showing — its Restart belonged to the version that is gone.
      if (parsed.data.version === version.value) {
        version.value = null
      }

      void queryCache.invalidateQueries({ key: QUERY_KEYS.update.root() })
    }
  })

  onScopeDispose(stop)

  return {
    version,
    restarting: computed(() => isLoading.value),
    async restart() {
      try {
        await restartForUpdate()
      } catch {
        // Reported by the mutation; the banner stays so the user can try again.
      }
    },
    dismiss() {
      // The toast answers one click twice (cancel, then dismiss); only the first dismissal of a
      // version is recorded in main.
      if (version.value === null) {
        return
      }

      version.value = null
      // Recorded in main so a window created later this launch is not shown the notice again;
      // the staged bundle (and its install on quit) is main's and stays put either way.
      void dismissForUpdate().catch(() => {
        // The local hide stands; there is nothing the notice needs from the answer.
      })
    }
  }
}
