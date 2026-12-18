<script setup lang="ts">
import { computed } from 'vue'
import AppButton from '~/components/AppButton.vue'
import { useUpdatesStore } from '~/composables/useUpdates'

/**
 * The staged update's persistent surface: one strip above the routed screen, offered once per
 * renderer session. `Later` hides it and leaves the attention dots lit; it rests in flow, so every
 * destination gets it without covering the screen below.
 */
const store = useUpdatesStore()
const visible = computed(() => store.bannerVisible)
const busy = computed(() => store.applying)

function dismiss(): void {
  store.dismissBanner()
}

function apply(): void {
  void store.apply()
}
</script>

<template>
  <section
    v-if="visible"
    class="app-update-banner"
    role="status"
    aria-label="Update ready"
    data-test="update-banner"
  >
    <div class="app-update-banner__row">
      <div class="app-update-banner__copy">
        <span
          class="app-notice-dot"
          aria-hidden="true"
        />
        <span class="app-update-banner__title">Update ready</span>
        <span class="app-update-banner__meta">Version {{ store.updateVersion }} is ready to install</span>
      </div>
      <div class="app-update-banner__actions">
        <AppButton
          variant="ghost"
          size="compact"
          :disabled="busy"
          data-test="update-banner-later"
          @click="dismiss"
        >
          Later
        </AppButton>
        <AppButton
          variant="primary"
          size="compact"
          :disabled="busy"
          data-test="update-banner-apply"
          @click="apply"
        >
          {{ busy ? 'Restarting…' : 'Restart & Apply' }}
        </AppButton>
      </div>
    </div>
  </section>
</template>
