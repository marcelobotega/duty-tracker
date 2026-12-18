import { computed, type ComputedRef } from 'vue'
import { useOpenExternal } from '~/queries/external'

export interface UseExternalLinkResult {
  /** True while the open request is in flight. */
  opening: ComputedRef<boolean>
  /** Asks main to open the URL through the allowlisted operation; failures are toasted. */
  open: (url: string) => Promise<void>
}

/** The renderer's one door to `external:open`, used by Settings' WCA reference. */
export function useExternalLink(): UseExternalLinkResult {
  const { mutateAsync, isLoading } = useOpenExternal()

  return {
    opening: computed(() => isLoading.value),
    async open(url: string): Promise<void> {
      try {
        await mutateAsync(url)
      } catch {
        // Reported by the mutation; the link stays available to try again.
      }
    }
  }
}
