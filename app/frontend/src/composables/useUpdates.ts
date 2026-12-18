import { defineStore } from 'pinia'
import { computed, onScopeDispose, watch, ref, type ComputedRef, type Ref } from 'vue'
import { api, call, reportFailure } from '~/api'
import type { UpdateStatus } from '~/contract/updates'
import { toast } from '~/toast'

async function checkForUpdates(): Promise<void> {
  try {
    await call(() => api().updates.check())
  } catch (error_) {
    reportFailure(error_, 'The update check failed')
  }
}

async function applyUpdate(): Promise<void> {
  try {
    await call(() => api().updates.apply())
  } catch (error_) {
    reportFailure(error_, 'The update could not be restarted')
  }
}

export const useUpdatesStore = defineStore('updates', () => {
  const status = ref<UpdateStatus | undefined>()
  const savingAutomatic = ref(false)
  const applying = ref(false)
  // One update banner per renderer session; Later hides it and leaves the dot lit.
  const bannerOffered = ref(false)
  const bannerDismissed = ref(false)

  const ready = computed(() => status.value?.state === 'ready')
  const bannerVisible = computed(() => bannerOffered.value && !bannerDismissed.value)
  const state = computed(() => status.value?.state ?? 'idle')
  const currentVersion = computed(() => status.value?.currentVersion ?? '')
  const updateVersion = computed(() => status.value?.version ?? '')
  const notes = computed(() => status.value?.notes ?? '')
  const error = computed(() => status.value?.error ?? '')
  const automatic = computed(() => status.value?.automatic ?? true)
  const written = computed(() => status.value?.written ?? 0)
  const total = computed(() => status.value?.total ?? 0)

  let revision = 0

  function setStatus(next: UpdateStatus): void {
    revision += 1
    status.value = next
  }

  async function refresh(): Promise<void> {
    const startedAt = revision
    try {
      const next = await call(() => api().updates.status())
      if (revision === startedAt) {
        setStatus(next)
      }
    } catch {
      // The next event or a manual check answers.
    }
  }

  async function setAutomatic(enabled: boolean): Promise<void> {
    if (savingAutomatic.value) {
      return
    }
    savingAutomatic.value = true
    try {
      const saved = await call(() => api().updates.setAutomatic({ automatic: enabled }))
      if (status.value !== undefined) {
        setStatus({ ...status.value, automatic: saved.automatic })
      }
    } catch (error_) {
      reportFailure(error_, 'The update setting could not be saved')
    } finally {
      savingAutomatic.value = false
    }
  }

  function offerBanner(): void {
    if (status.value?.state === 'ready') {
      bannerOffered.value = true
    }
  }

  function dismissBanner(): void {
    bannerDismissed.value = true
  }

  async function apply(): Promise<void> {
    if (applying.value) {
      return
    }
    applying.value = true
    try {
      await applyUpdate()
    } finally {
      applying.value = false
    }
  }

  return {
    status,
    savingAutomatic,
    applying,
    bannerVisible,
    ready,
    state,
    currentVersion,
    updateVersion,
    notes,
    error,
    automatic,
    written,
    total,
    setStatus,
    refresh,
    offerBanner,
    dismissBanner,
    check: checkForUpdates,
    apply,
    setAutomatic
  }
})

export function useUpdateFeed(shellReady: Ref<boolean> | ComputedRef<boolean>): void {
  const store = useUpdatesStore()
  let stop: (() => void) | undefined
  let started = false

  function announceReady(): void {
    store.offerBanner()
  }

  function handle(status: UpdateStatus): void {
    store.setStatus(status)
    if (!shellReady.value) {
      return
    }
    if (status.notice === 'up-to-date') {
      toast('Duty Tracker is up to date')
    } else if (status.notice === 'error') {
      toast('The update check failed', {
        variant: 'failure',
        description: status.error === '' ? undefined : status.error
      })
    }
    announceReady()
  }

  function announceAfterRefresh(): void {
    void store.refresh().then(() => {
      if (shellReady.value) {
        announceReady()
      }
    })
  }

  function start(): void {
    started = true
    stop = window.api.updates.on(handle)
    announceAfterRefresh()
  }

  watch(
    shellReady,
    (ready) => {
      if (!ready) {
        return
      }
      if (started) {
        announceReady()
        announceAfterRefresh()
      } else {
        start()
      }
    },
    { immediate: true }
  )

  onScopeDispose(() => {
    stop?.()
  })
}
