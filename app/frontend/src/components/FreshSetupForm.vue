<script setup lang="ts">
import { DAYS_OF_WEEK, type EngineerProfile, type EngineerProfileInput } from '~/contract/profile'
import AppButton from '~/components/AppButton.vue'
import AppField from '~/components/AppField.vue'
import { useFreshSetup } from '~/composables/useFreshSetup'
import { DAY_LABELS } from '~/composables/useProfileForm'

/**
 * The fresh-setup step's two questions (#504): an hourly rate and the working days. The operation keeps
 * everything the request omits, so the window, the standby percentages and the feed URL stay as the seed
 * wrote them. Nor does this screen touch the rate table: the three base rates and the 72 allowance rows
 * are the seed's.
 *
 * The wizard mounts this once the profile read has answered, the way `/settings/profile` mounts its
 * form: the days start as the stored ones rather than as a guess that fills itself in later.
 *
 * The rate is an `AppField` around a native input, as the profile pane's fields are; the working days
 * are pressed buttons, and the pressed one is the answer (`aria-pressed`), not a colour.
 */
const props = defineProps<{
  profile: EngineerProfile
  save: (input: EngineerProfileInput) => Promise<void>
}>()

const emit = defineEmits<{ saved: [], back: [] }>()

const { hourlyRate, workingDays, fieldErrors, saving, toggleDay, submit } = useFreshSetup({
  profile: props.profile,
  save: props.save
})

async function onSave(): Promise<void> {
  if (await submit()) {
    emit('saved')
  }
}
</script>

<template>
  <form
    class="space-y-6"
    @submit.prevent="onSave"
  >
    <div>
      <h2 class="text-ink text-15 font-semibold">
        Start from scratch
      </h2>
      <p class="text-muted mt-1 text-12">
        Two values are yours to set. The allowance table and the standby percentages ship with the
        app, and both settings screens can change them later.
      </p>
    </div>

    <AppField
      label="Hourly rate"
      name="setup-hourly-rate"
      :invalid="Boolean(fieldErrors.hourlyRate)"
    >
      <input
        id="setup-hourly-rate"
        v-model="hourlyRate"
        aria-label="Hourly rate"
        inputmode="decimal"
        placeholder="42.50"
        class="w-48"
        :disabled="saving"
        data-test="hourly-rate"
      >
      <template
        v-if="fieldErrors.hourlyRate"
        #error
      >
        {{ fieldErrors.hourlyRate }}
      </template>
    </AppField>

    <fieldset class="space-y-2 border-0 p-0">
      <legend class="text-ink text-12 font-medium">
        Working days
      </legend>

      <div class="flex flex-wrap gap-2">
        <AppButton
          v-for="day in DAYS_OF_WEEK"
          :key="day"
          type="button"
          size="compact"
          :variant="workingDays.includes(day) ? 'primary' : 'secondary'"
          :aria-pressed="workingDays.includes(day)"
          :disabled="saving"
          :data-test="`day-${day}`"
          @click="toggleDay(day)"
        >
          {{ DAY_LABELS[day] }}
        </AppButton>
      </div>

      <p
        v-if="fieldErrors.workingDays"
        class="app-pane__error"
      >
        {{ fieldErrors.workingDays }}
      </p>
    </fieldset>

    <div class="flex items-center gap-2">
      <AppButton
        type="submit"
        variant="primary"
        data-test="save-fresh"
        :loading="saving"
      >
        Save and finish
      </AppButton>
      <AppButton
        type="button"
        variant="ghost"
        :disabled="saving"
        @click="emit('back')"
      >
        Back
      </AppButton>
    </div>
  </form>
</template>
