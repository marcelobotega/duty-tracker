<script setup lang="ts">
import AppButton from '~/components/AppButton.vue'
import AppLogo from '~/components/AppLogo.vue'
import FreshSetupStep from '~/components/FreshSetupStep.vue'
import { useSetup } from '~/composables/useSetup'
import { ref } from 'vue'

/**
 * The first thing a new user sees (#504). It is not a route — the shell decides between this and the
 * app (`SetupGate`), so the wizard cannot be reached from a link and a completed app never shows it.
 *
 * Both ways out end with `setup:complete`, which records the minute so the wizard does not come back:
 *
 * - **fresh setup** writes the profile and then records the setup. Skipping is the same record without
 *   the write, because the migrations' seed is already a working default — the default profile, the three
 *   base rates and the 72 allowance rows.
 */
const emit = defineEmits<{ finished: [] }>()

type Step = 'choose' | 'fresh'

const step = ref<Step>('choose')
const { complete, completing } = useSetup()

/** The write that says the wizard ran. False when it could not be written, which the toast explained. */
async function record(): Promise<boolean> {
  try {
    await complete()

    return true
  } catch {
    return false
  }
}

/**
 * Skipping and finishing the fresh setup: the app appears once the record has landed. A record that did
 * not land leaves the wizard up, because closing it would show a home screen to a store that still says
 * the first run is due.
 */
async function finish(): Promise<void> {
  if (await record()) {
    emit('finished')
  }
}
</script>

<template>
  <div class="app-wizard">
    <div class="app-wizard__column">
      <AppLogo class="mb-6" />

      <template v-if="step === 'choose'">
        <h1 class="text-ink text-20 font-semibold">
          Welcome to Duty Tracker
        </h1>
        <p class="text-muted mt-2 text-12">
          Your history lives in one file on this computer. Choose how to start.
        </p>

        <!-- The two path cards of `docs/design/prototypes`' wizard sheet, in the panel's own edge and
             radius; the wizard's words and fields are #504's. -->
        <div
          class="mt-6 rounded-lg border border-rule p-4"
          data-test="path-fresh"
        >
          <h2 class="text-ink text-13 font-medium">
            Start from scratch
          </h2>
          <p class="text-muted mt-1 text-12">
            Set your hourly rate and working days. The allowance table the app ships with stays as it
            is.
          </p>
          <AppButton
            class="mt-4"
            variant="primary"
            data-test="choose-fresh"
            @click="step = 'fresh'"
          >
            Set up my profile
          </AppButton>
        </div>

        <div class="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-4">
          <AppButton
            variant="ghost"
            data-test="skip"
            :loading="completing"
            @click="finish"
          >
            Skip for now
          </AppButton>
          <p class="text-muted text-11">
            Skipping keeps the default profile and the shipped rate table; both screens in Settings can
            change them later.
          </p>
        </div>
      </template>

      <template v-else>
        <FreshSetupStep
          @saved="finish"
          @back="step = 'choose'"
        />
      </template>
    </div>
  </div>
</template>
