<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import type { OnCallPeriodReport } from '~/contract/report'
import AppButton from '~/components/AppButton.vue'
import AppDialog from '~/components/AppDialog.vue'
import { useReportWalk } from '~/composables/useReportWalk'
import { formatDate, formatDateLong, formatDateTime } from '~/utils/dates'
import { plainDecimalText } from '~/utils/decimal'
import {
  OVERTIME_PLAN,
  STANDBY_PLAN,
  STANDBY_RATE_TYPES,
  overtimeOptionLabel,
  standbyOptionLabel
} from '~/utils/myhr'

/**
 * The walk (#613): one MyHR entry at a time, in the form's order. It reads the report answer the
 * segment already holds — no second read — and holds nothing once it closes. `Back`, `Next` and
 * `Done` are someone else's buttons in the sheet's foot; the eyebrow is the only position signal
 * and the live region is the only announcement.
 *
 * The order is the form's, not the report's grouping: standby by rate type and then by date, because
 * MyHR asks for the option before it accepts a day, then the overtime lines in the answer's order.
 * A holiday is named beside the option because that is how the form prices the day.
 */
const props = defineProps<{ report: OnCallPeriodReport }>()

const { open, close } = useReportWalk()
const index = ref(0)

interface WalkEntry {
  plan: string
  option: string
  /** The holiday on the option line, when the answer names one for the day. */
  holiday?: string
  date: string
  hours: string
}

const entries = computed<WalkEntry[]>(() => {
  const holidays = new Map(
    (props.report.holidays ?? []).map((holiday) => [holiday.date, holiday.name])
  )
  const standby = STANDBY_RATE_TYPES.flatMap((rateType) =>
    (props.report.standbyLines ?? [])
      .filter((line) => line.rateType === rateType)
      .sort((left, right) => left.date.localeCompare(right.date))
      .map((line) => ({
        plan: STANDBY_PLAN,
        option: standbyOptionLabel(rateType),
        holiday: holidays.get(line.date) || undefined,
        date: line.date,
        hours: plainDecimalText(line.hours)
      }))
  )
  const overtime = (props.report.overtimeLines ?? []).map((line) => ({
    plan: OVERTIME_PLAN,
    option: overtimeOptionLabel(line),
    date: line.date,
    hours: plainDecimalText(line.hours)
  }))

  return [...standby, ...overtime]
})

const entry = computed(() => entries.value[index.value] as WalkEntry)
const last = computed(() => index.value === entries.value.length - 1)
const period = computed(
  () =>
    `${formatDateTime(props.report.periodStart)} → ${formatDateTime(props.report.periodEnd)}`
)

const announcement = computed(() => {
  const current = entry.value
  const hours = current.hours === '1' ? 'hour' : 'hours'

  return `Entry ${index.value + 1} of ${entries.value.length}. ${current.plan}. ${current.option}. ${formatDateLong(current.date)}. ${current.hours} ${hours}.`
})

function next(): void {
  if (!last.value) {
    index.value += 1
  }
}

function back(): void {
  if (index.value > 0) {
    index.value -= 1
  }
}

/** `→` advances whatever has focus and `←` goes back, as the segment's contract says. */
function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'ArrowRight') {
    event.preventDefault()
    next()
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault()
    back()
  }
}

onMounted(() => document.addEventListener('keydown', onKeydown))
onUnmounted(() => document.removeEventListener('keydown', onKeydown))
</script>

<template>
  <AppDialog
    :open="open"
    title="Enter in MyHR"
    @update:open="(value: boolean) => (value ? undefined : close())"
  >
    <div
      class="app-walk"
      data-test="report-walk"
    >
      <AppButton
        class="app-walk__close"
        icon="close"
        size="compact"
        variant="ghost"
        aria-label="Close"
        @click="close"
      />

      <p class="app-walk__eyebrow">
        <span data-test="walk-count">Entry {{ index + 1 }} of {{ entries.length }}</span>
        <span
          class="app-walk__period"
          data-test="walk-period"
        >{{ period }}</span>
      </p>

      <dl class="app-walk__chosen">
        <div class="app-walk__row">
          <dt>Plan</dt>
          <dd data-test="walk-plan">
            {{ entry.plan }}
          </dd>
        </div>
        <div class="app-walk__row">
          <dt>Option</dt>
          <dd>
            <span data-test="walk-option">{{ entry.option }}</span>
            <span
              v-if="entry.holiday"
              class="app-walk__holiday"
              data-test="walk-holiday"
            >{{ entry.holiday }}</span>
          </dd>
        </div>
      </dl>

      <div class="app-walk__typed">
        <div class="app-walk__field">
          <span class="app-walk__label">Date</span>
          <span
            class="app-walk__figure"
            data-test="walk-date"
          >{{ formatDate(entry.date) }}</span>
        </div>
        <div class="app-walk__field">
          <span class="app-walk__label">Hours</span>
          <span
            class="app-walk__figure"
            data-test="walk-hours"
          >{{ entry.hours }}</span>
        </div>
      </div>

      <output
        class="app-walk__announcement"
        aria-live="polite"
        data-test="walk-announcement"
      >
        {{ announcement }}
      </output>
    </div>

    <template #footer>
      <AppButton
        variant="ghost"
        icon="back"
        data-test="walk-back"
        :disabled="index === 0"
        @click="back"
      >
        Back
      </AppButton>

      <AppButton
        v-if="!last"
        variant="primary"
        icon="forward"
        autofocus
        data-test="walk-next"
        @click="next"
      >
        Next
      </AppButton>
      <AppButton
        v-else
        variant="primary"
        autofocus
        data-test="walk-done"
        @click="close"
      >
        Done
      </AppButton>
    </template>
  </AppDialog>
</template>
