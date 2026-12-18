<script setup lang="ts">
import type { OnCallPeriod } from '~/contract/on-call-period'
import AppButton from '~/components/AppButton.vue'
import AppDateTimeField from '~/components/AppDateTimeField.vue'
import AppField from '~/components/AppField.vue'
import {
  holidayDateError,
  holidayNameError,
  useOnCallPeriodForm,
  type PeriodFormMode
} from '~/composables/useOnCallPeriodForm'
import { formatDateShort } from '~/utils/dates'

/**
 * The create and edit form (#500, #609, #613): the body of the period sheet, not a screen. The range
 * is two `AppDateTimeField`s at minute precision — the store's unit — and the holiday set is edited
 * row by row and replaced whole on save, which is what the operation does. The sheet owns the title,
 * the footer's actions and the delete that an edit offers, so this component owns the fields alone
 * and exposes the one call the footer needs.
 *
 * The range fields and the holiday date bind wall-clock text, never a date library's value. The
 * wrapper owns `en-GB` and the twenty-four-hour clock, so the form's models are the strings the
 * operations take (`docs/design/report.md` § What the walk deletes).
 *
 * Inline complaints come from two places: the form's own rules (both ends present, the end after the
 * start, a holiday date inside the range and not listed twice) and the ones the boundary or the
 * domain names. The latter carry paths such as `holidays.2.date`, so they land on the row that has
 * to change; everything else was toasted when the mutation settled.
 */
const props = defineProps<{
  mode: PeriodFormMode
  /** The period an edit starts from; a create has none. */
  period?: OnCallPeriod | null
}>()

const {
  startDateTime,
  endDateTime,
  holidays,
  newHolidayDate,
  newHolidayName,
  fieldErrors,
  readable,
  startError,
  endError,
  holidayFieldError,
  saving,
  addHoliday,
  removeHoliday,
  save
} = useOnCallPeriodForm({ mode: props.mode, period: props.period })

// The footer's press: `save` answers whether it landed, and names its refusals on the fields.
defineExpose({ save, isSaving: () => saving.value })
</script>

<template>
  <div class="app-pane">
    <section class="app-pane__section">
      <div>
        <h2 class="app-group__heading">
          Date and time
        </h2>
        <p class="app-group__hint">
          The window this period covers, from handover to handover.
        </p>
      </div>

      <div class="app-pane__row app-pane__row--fields">
        <AppDateTimeField
          v-model="startDateTime"
          v-model:readable="readable.start"
          label="Start"
          description="When this period begins."
          class="app-pane__field"
          data-test="period-start"
          required
          :invalid="Boolean(startError)"
          :disabled="saving"
        >
          <template
            v-if="startError"
            #error
          >
            {{ startError }}
          </template>
        </AppDateTimeField>

        <AppDateTimeField
          v-model="endDateTime"
          v-model:readable="readable.end"
          label="End"
          description="When it hands over to the next period."
          class="app-pane__field"
          data-test="period-end"
          required
          :invalid="Boolean(endError)"
          :disabled="saving"
        >
          <template
            v-if="endError"
            #error
          >
            {{ endError }}
          </template>
        </AppDateTimeField>
      </div>
    </section>

    <section class="app-pane__section">
      <div>
        <h2 class="app-group__heading">
          Holidays
        </h2>
        <p class="app-group__hint">
          Days off inside this period, priced at the Sunday / Holiday rate.
        </p>
      </div>

      <div
        v-if="holidays.length > 0"
        class="app-settings-group"
      >
        <div
          v-for="(holiday, index) in holidays"
          :key="holiday.date"
          class="app-settings-row app-period-form__holiday-row"
        >
          <div class="app-settings-row__copy">
            <p class="app-settings-row__label">
              {{ formatDateShort(holiday.date) }}
            </p>
          </div>

          <div class="app-period-form__holiday-name">
            <AppField
              class="app-field--quiet-label"
              label="Holiday name"
              :name="`holiday-name-${index}`"
              :invalid="Boolean(holidayNameError(fieldErrors, index))"
            >
              <input
                :id="`holiday-name-${index}`"
                v-model="holiday.name"
                aria-label="Holiday name"
                placeholder="Holiday name (optional)"
                :disabled="saving"
              >
              <template
                v-if="holidayNameError(fieldErrors, index)"
                #error
              >
                {{ holidayNameError(fieldErrors, index) }}
              </template>
            </AppField>
          </div>

          <AppButton
            variant="destructive"
            size="compact"
            icon="delete"
            :aria-label="`Remove the holiday on ${formatDateShort(holiday.date)}`"
            :disabled="saving"
            @click="removeHoliday(holiday.date)"
          />

          <p
            v-if="holidayDateError(fieldErrors, index)"
            class="app-pane__error app-settings-row__error"
          >
            {{ holidayDateError(fieldErrors, index) }}
          </p>
        </div>
      </div>

      <p
        v-else
        class="app-group__hint"
      >
        No holidays for this period.
      </p>

      <div class="app-settings-group">
        <div class="app-settings-row app-settings-row--stacked">
          <div class="app-settings-row__copy">
            <p class="app-settings-row__label">
              Add a holiday
            </p>
            <p class="app-settings-row__description">
              Pick the date and, if you like, name it. It joins the list above and saves with the
              period.
            </p>
          </div>

          <div class="app-settings-row__actions app-settings-row__actions--end">
            <AppDateTimeField
              v-model="newHolidayDate"
              v-model:readable="readable.holiday"
              label="Date"
              class="app-period-form__holiday-date"
              granularity="day"
              required
              data-test="holiday-date"
              :invalid="Boolean(holidayFieldError)"
              :disabled="saving"
            >
              <template
                v-if="holidayFieldError"
                #error
              >
                {{ holidayFieldError }}
              </template>
            </AppDateTimeField>

            <AppField
              class="app-period-form__holiday-name-field"
              label="Name (optional)"
              name="holiday-name"
            >
              <input
                id="holiday-name"
                v-model="newHolidayName"
                aria-label="Name (optional)"
                placeholder="e.g. Company day off"
                :disabled="saving"
              >
            </AppField>

            <AppButton
              variant="primary"
              icon="create"
              :disabled="saving || !readable.holiday"
              @click="addHoliday"
            >
              Add
            </AppButton>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
