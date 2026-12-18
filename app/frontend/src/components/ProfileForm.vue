<script setup lang="ts">
import type { EngineerProfile, EngineerProfileInput } from '~/contract/profile'
import { DAYS_OF_WEEK } from '~/contract/profile'
import AppButton from '~/components/AppButton.vue'
import AppDialog from '~/components/AppDialog.vue'
import AppField from '~/components/AppField.vue'
import AppTimeInput from '~/components/AppTimeInput.vue'
import { DAY_LABELS, useProfileForm } from '~/composables/useProfileForm'

/**
 * The engineer profile form (#503, #612): the Profile pane's body, below the `Appearance` control.
 *
 * Every complaint is shown where it was raised: the form's own (a missing time, a value that is not
 * a number, no working day) and the operation's, which names the input it refused through the
 * envelope's `details`. The rate above 200 is not a rule — the operation accepts it — so it asks for
 * a confirmation instead of refusing.
 *
 * The feed URL left this form for the pane named after it, so the form sends the profile's five
 * rate and schedule fields and nothing about the calendar: a save here cannot clear or rewrite a
 * URL the feed pane owns. There is no save button: the composable autosaves every change (debounced),
 * and the form submit that remains only flushes on Enter.
 */
const props = defineProps<{
  profile: EngineerProfile
  save: (input: EngineerProfileInput) => Promise<void>
}>()

const {
  workingDays,
  workStartTime,
  workEndTime,
  hourlyRate,
  standbyWeekdaySaturdayPercentage,
  standbyWeekdaySundayHolidayPercentage,
  fieldErrors,
  saving,
  confirming,
  toggleDay,
  submit,
  confirmHighRate,
  cancelHighRate
} = useProfileForm({ profile: props.profile, save: props.save })
</script>

<template>
  <form
    class="app-pane"
    @submit.prevent="submit"
  >
    <section class="app-pane__section">
      <h2 class="app-group__heading">
        Work schedule
      </h2>

      <div class="app-settings-group">
        <div class="app-settings-row">
          <div class="app-settings-row__copy">
            <p
              id="working-days-label"
              class="app-pane__label"
            >
              Working days
            </p>
            <p class="app-settings-row__description">
              Days treated as ordinary working days when pricing overtime.
            </p>
          </div>

          <fieldset
            class="app-pane__row app-settings-row__control app-settings-row__control--wide"
            aria-labelledby="working-days-label"
          >
            <AppButton
              v-for="day in DAYS_OF_WEEK"
              :key="day"
              size="compact"
              :variant="workingDays.includes(day) ? 'primary' : 'secondary'"
              :aria-pressed="workingDays.includes(day)"
              :disabled="saving"
              :data-test="`day-${day}`"
              @click="toggleDay(day)"
            >
              {{ DAY_LABELS[day] }}
            </AppButton>
          </fieldset>

          <p
            v-if="fieldErrors.workingDays"
            class="app-pane__error app-settings-row__error"
          >
            {{ fieldErrors.workingDays }}
          </p>
        </div>
      </div>
    </section>

    <section class="app-pane__section">
      <h2 class="app-group__heading">
        Working hours
      </h2>

      <div class="app-settings-group">
        <div class="app-settings-row">
          <div class="app-settings-row__copy">
            <p class="app-settings-row__label">
              Working hours
            </p>
            <p class="app-settings-row__description">
              Your typical working hours. Work inside this window is paid at the standard rate;
              every overtime calculation prices work outside it.
            </p>
          </div>

          <div class="app-settings-row__fields">
            <AppField
              label="Start time"
              name="work-start-time"
              :invalid="Boolean(fieldErrors.workStartTime)"
            >
              <AppTimeInput
                id="work-start-time"
                v-model="workStartTime"
                :disabled="saving"
              />
              <template
                v-if="fieldErrors.workStartTime"
                #error
              >
                {{ fieldErrors.workStartTime }}
              </template>
            </AppField>

            <AppField
              label="End time"
              name="work-end-time"
              :invalid="Boolean(fieldErrors.workEndTime)"
            >
              <AppTimeInput
                id="work-end-time"
                v-model="workEndTime"
                :disabled="saving"
              />
              <template
                v-if="fieldErrors.workEndTime"
                #error
              >
                {{ fieldErrors.workEndTime }}
              </template>
            </AppField>
          </div>
        </div>
      </div>
    </section>

    <section class="app-pane__section">
      <h2 class="app-group__heading">
        Compensation
      </h2>

      <div class="app-settings-group">
        <div class="app-settings-row">
          <div class="app-settings-row__copy">
            <p class="app-settings-row__label">
              Hourly rate
            </p>
            <p class="app-settings-row__description">
              Used to estimate the cost of on-call periods and incidents. It prices every standby
              day and every overtime hour in the report.
            </p>
          </div>

          <div class="app-settings-row__control">
            <AppField
              label="Hourly rate"
              name="hourly-rate"
              :invalid="Boolean(fieldErrors.hourlyRate)"
            >
              <span class="app-field__prefix-control">
                <span
                  class="app-field__prefix"
                  aria-hidden="true"
                >€</span>
                <input
                  id="hourly-rate"
                  v-model="hourlyRate"
                  aria-label="Hourly rate"
                  inputmode="decimal"
                  placeholder="42.50"
                  :disabled="saving"
                >
              </span>
              <template
                v-if="fieldErrors.hourlyRate"
                #error
              >
                {{ fieldErrors.hourlyRate }}
              </template>
            </AppField>
          </div>
        </div>
      </div>
    </section>

    <section class="app-pane__section">
      <h2 class="app-group__heading">
        Standby hours compensation
      </h2>

      <div class="app-settings-group">
        <div class="app-settings-row">
          <div class="app-settings-row__copy">
            <p class="app-settings-row__label">
              Weekday / Saturday
            </p>
            <p class="app-settings-row__description">
              Percentage of a monthly salary (hourly rate × 160 h) paid per standby day of this type.
            </p>
          </div>

          <div class="app-settings-row__control">
            <AppField
              label="Weekday / Saturday"
              name="standby-weekday-saturday"
              :invalid="Boolean(fieldErrors.standbyWeekdaySaturdayPercentage)"
            >
              <input
                id="standby-weekday-saturday"
                v-model="standbyWeekdaySaturdayPercentage"
                aria-label="Weekday / Saturday"
                inputmode="decimal"
                placeholder="0.067"
                :disabled="saving"
              >
              <template
                v-if="fieldErrors.standbyWeekdaySaturdayPercentage"
                #error
              >
                {{ fieldErrors.standbyWeekdaySaturdayPercentage }}
              </template>
            </AppField>
          </div>
        </div>

        <div class="app-settings-row">
          <div class="app-settings-row__copy">
            <p class="app-settings-row__label">
              Sunday / Holiday
            </p>
            <p class="app-settings-row__description">
              Percentage of a monthly salary (hourly rate × 160 h) paid per standby day of this type.
            </p>
          </div>

          <div class="app-settings-row__control">
            <AppField
              label="Sunday / Holiday"
              name="standby-sunday-holiday"
              :invalid="Boolean(fieldErrors.standbyWeekdaySundayHolidayPercentage)"
            >
              <input
                id="standby-sunday-holiday"
                v-model="standbyWeekdaySundayHolidayPercentage"
                aria-label="Sunday / Holiday"
                inputmode="decimal"
                placeholder="0.084"
                :disabled="saving"
              >
              <template
                v-if="fieldErrors.standbyWeekdaySundayHolidayPercentage"
                #error
              >
                {{ fieldErrors.standbyWeekdaySundayHolidayPercentage }}
              </template>
            </AppField>
          </div>
        </div>
      </div>
    </section>

    <AppDialog
      :open="confirming"
      title="High hourly rate"
      @update:open="(open: boolean) => { if (!open) cancelHighRate() }"
    >
      <p>
        The hourly rate of <strong>€{{ hourlyRate }}</strong> is unusually high. It prices every
        standby day and every overtime hour, so please confirm it is the rate you mean.
      </p>

      <template #footer>
        <AppButton
          :disabled="saving"
          data-test="cancel-high-rate"
          @click="cancelHighRate"
        >
          Cancel
        </AppButton>
        <AppButton
          variant="primary"
          :loading="saving"
          data-test="confirm-high-rate"
          @click="confirmHighRate"
        >
          Confirm
        </AppButton>
      </template>
    </AppDialog>
  </form>
</template>
