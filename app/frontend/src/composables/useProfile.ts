import { useQuery } from '@pinia/colada'
import { computed } from 'vue'
import type { EngineerProfileInput } from '~/contract/profile'
import { rethrowFieldFailure } from '~/api'
import { profileQuery, useUpdateProfile } from '~/queries/profile'

export function useProfile() {
  const {
    state: profileState,
    data: profile,
    asyncStatus
  } = useQuery(() => ({ ...profileQuery }))

  const pending = computed(() => asyncStatus.value === 'loading')
  const error = computed(() => (profileState.value.error as Error | null) ?? null)

  const { mutateAsync } = useUpdateProfile()

  async function save(request: EngineerProfileInput): Promise<void> {
    try {
      await mutateAsync(request)
    } catch (error) {
      // A failure that names a field is the form's: it carries the detail. Everything else was toasted
      // when the mutation settled. Either way the profile was not written, so the rejection is passed
      // on: a caller that treats a resolved save as "saved" would finish a setup that never happened.
      rethrowFieldFailure(error)

      throw error
    }
  }

  return { profile, pending, error, save }
}
