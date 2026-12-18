<script setup lang="ts">
import AppAlert from '~/components/AppAlert.vue'
import AppButton from '~/components/AppButton.vue'
import SetupWizard from '~/components/SetupWizard.vue'
import { useSetup } from '~/composables/useSetup'
import { ref, watch } from 'vue'

/**
 * What the window shows first (#504): the first-run wizard, or the app.
 *
 * The decision starts as the store's answer (`setup:status`), not a flag in the window, so a reset makes
 * the wizard due again the moment its status lands. Two waits are deliberate:
 *
 * - nothing is rendered until the status has been read, because a home screen that flashes before the
 *   wizard would be exactly the empty app this screen exists to replace;
 * - a status that cannot be read says so and offers the read again, rather than putting the wizard in
 *   front of someone who has been using the app for months.
 *
 * `wizardUp` is the gap between the two answers. The status stops saying "due" before the person is
 * finished with the wizard — an import writes the five tables, so the store counts as set up from that
 * moment — and the summary of what arrived has not been read yet. The wizard therefore stays up until it
 * says it is done, which is the only signal that knows when the last step was read.
 */
const { status, pending, error, retry } = useSetup()

const wizardUp = ref(false)

watch(
  () => status.value?.completed,
  (completed) => {
    if (completed === false) {
      wizardUp.value = true
    }
  },
  { immediate: true }
)
</script>

<template>
  <!-- The window has no native title bar (#608), so the band is reserved before the shell exists:
       the first run can still be dragged, and its content clears the traffic lights. It is empty,
       like the shell's, and the gate adds no sidebar. Once the setup is recorded the shell replaces
       the whole frame, this wrapper included. -->
  <div
    v-if="status === undefined || wizardUp"
    class="app-setup"
  >
    <div
      class="app-setup__band"
      data-test="setup-band"
      aria-hidden="true"
    />

    <div class="app-setup__body">
      <div
        v-if="status === undefined && pending"
        class="flex min-h-full items-center justify-center"
      >
        <p class="app-loading">
          Loading…
        </p>
      </div>

      <div
        v-else-if="status === undefined"
        class="mx-auto max-w-xl px-6 py-16"
      >
        <AppAlert
          tone="err"
          title="Duty Tracker could not tell whether setup is finished"
          :description="error?.message ?? 'The read answered nothing.'"
          data-test="setup-error"
        >
          <template #actions>
            <AppButton
              icon="refresh"
              @click="retry"
            >
              Try again
            </AppButton>
          </template>
        </AppAlert>
      </div>

      <SetupWizard
        v-else
        @finished="wizardUp = false"
      />
    </div>
  </div>

  <slot v-else />
</template>
