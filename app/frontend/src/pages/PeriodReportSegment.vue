<script setup lang="ts">
import { computed, watch } from 'vue'
import AppAlert from '~/components/AppAlert.vue'
import AppBadge from '~/components/AppBadge.vue'
import AppButton from '~/components/AppButton.vue'
import ReportWalkSheet from '~/components/ReportWalkSheet.vue'
import { useMyhrCopy } from '~/composables/useMyhrCopy'
import { useOnCallPeriodReport } from '~/composables/useOnCallPeriodReport'
import { useReportWalk } from '~/composables/useReportWalk'
import { formatDate, formatDateShort, formatDateTime } from '~/utils/dates'
import { plainDecimalText } from '~/utils/decimal'
import {
  OVERTIME_PLAN,
  STANDBY_PLAN,
  overtimeOptionLabel,
  standbyOptionLabel
} from '~/utils/myhr'

/**
 * The `Report` segment (#610, #613): the compact period facts, the one fixed time-for-time note,
 * the day timeline with standby and overtime attached to their date, and the walk the header's
 * `Enter in MyHR` opens. The same answer arms the header's `Copy for MyHR`. No total.
 *
 * The report is one answer from `onCallPeriods:getReport` — the day entries, the holidays the
 * calculation priced and the overtime lines already grouped by date, option and allowance
 * percentage — so the screen groups nothing itself. A day entry names its MyHR standby option from
 * its rate type, and the overtime lines land on their date: the reader walks the period day by day
 * instead of matching rows across three tables.
 *
 * The earnings figure belongs to the `Earnings` segment, so this one prints none: a total under a
 * report would read as its lines' (`docs/design/report.md`).
 */
const props = defineProps<{ periodId: number }>()

const { report, pending, error, refetch } = useOnCallPeriodReport(() => props.periodId)
const { open } = useReportWalk()
const { setReport } = useMyhrCopy()

/**
 * The header's `Copy for MyHR` copies this answer, so the armed value follows the query, and the
 * query's own state decides whether there is an answer at all: while a refetch is pending or the
 * read failed, a cached Pinia Colada report is stale and must not stay copyable.
 */
const copyableReport = computed(() => (pending.value || error.value ? undefined : report.value))

watch(
  [() => props.periodId, copyableReport],
  ([periodId, next]) => setReport(periodId, next),
  { immediate: true }
)

type OvertimeRow = {
  date: string
  key: string
  option: string
  hours: string
}

/** The wire carries the rate type as a string; the domain promises these two. */
function standbyOptionOf(rateType: string): string {
  return standbyOptionLabel(
    rateType === 'SUNDAY_HOLIDAY' ? 'SUNDAY_HOLIDAY' : 'WEEKDAY_SATURDAY'
  )
}

const overtimeRows = computed<OvertimeRow[]>(() =>
  (report.value?.overtimeLines ?? []).map((line) => ({
    date: line.date,
    key: `${line.date}-${line.isAllowanceEntry ? line.allowancePercentage ?? 'allowance' : 'base'}`,
    option: overtimeOptionLabel(line),
    hours: plainDecimalText(line.hours)
  }))
)

/**
 * The period day by day: every standby entry and every overtime line merged under its date, in date
 * order. A date with overtime but no standby entry (a defensive case the calculation does not
 * produce) still gets a day rather than a lost line.
 */
const days = computed(() => {
  const standbyByDate = new Map(
    (report.value?.standbyLines ?? []).map((line) => [line.date, line] as const)
  )
  const overtimeByDate = new Map<string, OvertimeRow[]>()

  for (const line of overtimeRows.value) {
    const bucket = overtimeByDate.get(line.date)
    if (bucket === undefined) {
      overtimeByDate.set(line.date, [line])
    } else {
      bucket.push(line)
    }
  }

  const dates = [...new Set([...standbyByDate.keys(), ...overtimeByDate.keys()])].sort((a, b) =>
    a.localeCompare(b)
  )

  return dates.map((date) => {
    const standby = standbyByDate.get(date)
    const [dayNumber, month, year] = formatDate(date).split(' ')
    const option = standby === undefined ? '' : standbyOptionOf(standby.rateType)

    return {
      date,
      dayNumber,
      monthYear: `${month} ${year}`,
      weekday: standby?.dayLabel ?? '',
      standby:
        standby === undefined
          ? undefined
          : {
              rateType: standby.rateType,
              option,
              capped: standby.capped,
              hours: plainDecimalText(standby.hours)
            },
      overtime: overtimeByDate.get(date) ?? []
    }
  })
})

const overtimeCount = computed(() => overtimeRows.value.length)

const handoverStart = computed(() =>
  report.value === undefined ? '' : formatDateTime(report.value.periodStart)
)
const handoverEnd = computed(() =>
  report.value === undefined ? '' : formatDateTime(report.value.periodEnd)
)
const handover = computed(() =>
  report.value === undefined ? '' : `${handoverStart.value} → ${handoverEnd.value}`
)
const handoverStartTime = computed(() => report.value?.periodStart.slice(11, 16) ?? '')
const handoverEndTime = computed(() => report.value?.periodEnd.slice(11, 16) ?? '')

const NOTE =
  'A day off, or a part-time day, is time-for-time, not overtime. Discuss it with your manager.'
</script>

<template>
  <section
    class="app-segment"
    data-test="period-report"
  >
    <div class="app-segment__body">
      <p
        v-if="pending"
        class="app-loading"
      >
        Loading…
      </p>

      <AppAlert
        v-else-if="error"
        tone="err"
        title="The report could not be generated"
        :description="error.message"
      >
        <template #actions>
          <AppButton
            icon="refresh"
            @click="() => refetch()"
          >
            Try again
          </AppButton>
        </template>
      </AppAlert>

      <template v-else-if="report">
        <section class="app-report-summary">
          <dl class="app-report-summary__list">
            <div class="app-report-summary__row">
              <dt>Handover</dt>
              <dd>{{ handover }}</dd>
            </div>
            <div class="app-report-summary__row">
              <dt>Incidents</dt>
              <dd>{{ report.incidentCount }}</dd>
            </div>
            <div class="app-report-summary__row">
              <dt>Holidays</dt>
              <dd>
                <ul
                  v-if="(report.holidays ?? []).length > 0"
                  class="app-report-summary__holidays"
                  data-test="holidays"
                >
                  <li
                    v-for="holiday in report.holidays ?? []"
                    :key="holiday.date"
                  >
                    {{ holiday.name || 'Holiday' }}
                    <span class="app-report-summary__date">{{ formatDateShort(holiday.date) }}</span>
                  </li>
                </ul>
                <span v-else>None in this period</span>
              </dd>
            </div>
          </dl>

          <p
            class="app-report-note"
            data-test="report-note"
          >
            {{ NOTE }}
          </p>
        </section>

        <div
          class="app-timeline"
          data-test="report-timeline"
        >
          <div class="app-timeline__handover app-timeline__handover--start">
            <span class="app-timeline__handover-time">{{ handoverStartTime }}</span>
            <span
              class="app-timeline__rail"
              aria-hidden="true"
            ><span class="app-timeline__cap" /></span>
            <span class="app-timeline__handover-text">
              <b>Handover</b> · {{ handoverStart }}
            </span>
          </div>

          <ol
            class="app-timeline__days"
            aria-label="Days of this period"
          >
            <li
              v-for="day in days"
              :key="day.date"
              class="app-timeline__day"
              data-test="report-day"
              :data-date="day.date"
            >
              <h2 class="app-timeline__date">
                <span class="app-timeline__daynum">{{ day.dayNumber }}</span>{{ ' ' }}<span class="app-timeline__month">{{ day.monthYear }}</span>{{ ' ' }}<span class="app-timeline__weekday">{{ day.weekday }}</span>
              </h2>

              <span
                class="app-timeline__rail"
                aria-hidden="true"
              ><span class="app-timeline__dot" /></span>

              <div class="app-timeline__entries">
                <article
                  v-if="day.standby"
                  class="app-timeline-card"
                  data-test="standby-card"
                >
                  <div class="app-timeline-card__main">
                    <div class="app-timeline-card__title">
                      <AppBadge
                        :tone="day.standby.rateType === 'SUNDAY_HOLIDAY' ? 'ok' : 'neutral'"
                        :label="`Standby · ${day.standby.option}`"
                      />
                    </div>
                    <p class="app-timeline-card__plan">
                      {{ STANDBY_PLAN }} · {{ day.standby.option }}
                    </p>
                  </div>
                  <span class="app-timeline-card__hours">
                    <AppBadge
                      v-if="day.standby.capped"
                      tone="attention"
                      label="Capped at 15h"
                    />
                    {{ day.standby.hours }} h
                  </span>
                </article>

                <article
                  v-for="line in day.overtime"
                  :key="line.key"
                  class="app-timeline-card app-timeline-card--overtime"
                  data-test="overtime-line"
                >
                  <div class="app-timeline-card__main">
                    <div class="app-timeline-card__title">
                      <AppBadge
                        tone="attention"
                        label="Overtime"
                      />
                      <span>{{ line.option }}</span>
                    </div>
                    <p class="app-timeline-card__plan">
                      {{ OVERTIME_PLAN }}
                    </p>
                  </div>
                  <span class="app-timeline-card__hours">{{ line.hours }} h</span>
                </article>
              </div>
            </li>
          </ol>

          <div class="app-timeline__handover app-timeline__handover--end">
            <span class="app-timeline__handover-time">{{ handoverEndTime }}</span>
            <span
              class="app-timeline__rail"
              aria-hidden="true"
            ><span class="app-timeline__cap" /></span>
            <span class="app-timeline__handover-text">
              <b>Handover</b> · {{ handoverEnd }}
            </span>
          </div>
        </div>

        <p
          v-if="overtimeCount === 0"
          class="app-timeline__empty"
          data-test="overtime-empty"
        >
          No overtime in this period.
        </p>
      </template>
    </div>

    <ReportWalkSheet
      v-if="open && report"
      :report="report"
    />
  </section>
</template>
