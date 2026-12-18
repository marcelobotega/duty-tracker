<script setup lang="ts">
import { computed } from 'vue'
import AppAlert from '~/components/AppAlert.vue'
import AppButton from '~/components/AppButton.vue'
import AppSegmentedControl from '~/components/AppSegmentedControl.vue'
import { useExternalLink } from '~/composables/useExternalLink'
import { useUpdatesStore } from '~/composables/useUpdates'
import { renderReleaseNotes } from '~/utils/releaseNotes'

// Links open externally: same-frame navigation away from wails:// is not prevented, and
// external:open applies the allowlist.
const store = useUpdatesStore()
const { open: openExternal } = useExternalLink()

const AUTOMATIC_ITEMS = [
  { value: 'on', label: 'On' },
  { value: 'off', label: 'Off' }
] as const

const automaticValue = computed(() => (store.automatic ? 'on' : 'off'))
const busy = computed(() =>
  ['checking', 'downloading', 'verifying', 'installing', 'ready'].includes(store.state)
)
const checking = computed(() => store.state === 'checking')

const progress = computed<number | null>(() => {
  if (store.state !== 'downloading' || store.total <= 0) {
    return null
  }

  return Math.min(100, Math.round((store.written / store.total) * 100))
})

const notesHtml = computed(() => renderReleaseNotes(store.notes))

const statusText = computed(() => {
  switch (store.state) {
    case 'checking':
      return 'Checking for updates…'
    case 'downloading':
      return progress.value === null
        ? 'Downloading update…'
        : `Downloading update… ${progress.value}%`
    case 'verifying':
      return 'Verifying update…'
    case 'installing':
      return 'Installing update…'
    case 'ready':
      return `Version ${store.updateVersion} is ready to install.`
    case 'up-to-date':
      return 'Duty Tracker is up to date.'
    case 'error':
      return 'The last check failed.'
    default:
      return store.automatic ? 'Updates are checked automatically.' : 'Automatic updates are off.'
  }
})

function chooseAutomatic(value: string): void {
  void store.setAutomatic(value === 'on')
}

function checkNow(): void {
  void store.check()
}

function applyUpdate(): void {
  void store.apply()
}

function onNotesClick(event: MouseEvent): void {
  const target = event.target instanceof Element ? event.target.closest('a') : null
  if (target === null) {
    return
  }
  event.preventDefault()
  const href = target.getAttribute('href')
  if (href !== null) {
    void openExternal(href)
  }
}
</script>

<template>
  <div class="app-pane">
    <section class="app-pane__section">
      <h2 class="app-group__heading">
        Updates
      </h2>

      <div class="app-settings-group">
        <div class="app-settings-row">
          <div class="app-settings-row__copy">
            <p class="app-settings-row__label">
              Current version
            </p>
            <p
              class="app-settings-row__description"
              data-test="current-version"
            >
              {{ store.currentVersion || '—' }}
            </p>
          </div>
        </div>

        <div class="app-settings-row">
          <div class="app-settings-row__copy">
            <p class="app-settings-row__label">
              Automatically check for updates
            </p>
            <p class="app-settings-row__description">
              Check for and download updates in the background when the app is running.
            </p>
          </div>

          <div class="app-settings-row__control app-settings-row__control--wide">
            <AppSegmentedControl
              :items="AUTOMATIC_ITEMS"
              :value="automaticValue"
              label="Automatically check for updates"
              :aria-busy="store.savingAutomatic"
              data-test="automatic-updates"
              @change="chooseAutomatic"
            />
          </div>
        </div>

        <div class="app-settings-row">
          <div class="app-settings-row__copy">
            <p class="app-settings-row__label">
              Update status
            </p>
            <p
              class="app-settings-row__description"
              data-test="update-status"
            >
              {{ statusText }}
            </p>
          </div>

          <div class="app-settings-row__control app-updates__actions">
            <AppButton
              v-if="store.state === 'ready'"
              variant="primary"
              data-test="restart-apply"
              @click="applyUpdate"
            >
              Restart &amp; Apply
            </AppButton>
            <AppButton
              variant="secondary"
              :loading="checking"
              :disabled="busy"
              data-test="check-now"
              @click="checkNow"
            >
              Check now
            </AppButton>
          </div>
        </div>
      </div>

      <AppAlert
        v-if="store.state === 'error'"
        tone="err"
        title="Update check failed"
        :description="store.error"
      />
    </section>

    <section
      v-if="store.state === 'ready'"
      class="app-pane__section"
    >
      <h2 class="app-group__heading">
        What's new in {{ store.updateVersion }}
      </h2>

      <!-- eslint-disable vue/no-v-html -->
      <div
        v-if="notesHtml !== ''"
        class="app-release-notes"
        data-test="release-notes"
        @click="onNotesClick"
        v-html="notesHtml"
      />
      <!-- eslint-enable vue/no-v-html -->
      <p
        v-else
        class="app-group__hint"
        data-test="no-release-notes"
      >
        No release notes provided.
      </p>
    </section>
  </div>
</template>
