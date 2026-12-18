<script setup lang="ts">
import { computed, watch } from 'vue'
import AppAlert from '~/components/AppAlert.vue'
import AppBadge from '~/components/AppBadge.vue'
import AppButton from '~/components/AppButton.vue'
import AppDataDisplay from '~/components/AppDataDisplay.vue'
import ReportWalkSheet from '~/components/ReportWalkSheet.vue'
import { useMyhrCopy } from '~/composables/useMyhrCopy'
import { useOnCallPeriodReport } from '~/composables/useOnCallPeriodReport'
import { useReportWalk } from '~/composables/useReportWalk'
import type { DataDisplayColumn } from '~/types/data-display'
import { formatDate, formatDateShort, formatDateTime } from '~/utils/dates'
import { plainDecimalText } from '~/utils/decimal'
import {
  OVERTIME_PLAN,
  STANDBY_PLAN,
  STANDBY_RATE_TYPES,
  overtimeOptionLabel,
  standbyOptionLabel
} from '~/utils/myhr'

/**
 * The `Report` segment (#610, #613): the minimal summary, the one fixed time-for-time note, the
 * standby and overtime displays, and the walk the header's `Enter in MyHR` opens. The same answer
 * arms the header's `Copy for MyHR`. No total.
 *
 * The report is one answer from `onCallPeriods:getReport` — the day entries, the holidays the
 * calculation priced and the overtime lines already grouped by date, option and allowance
 * percentage — so the screen groups nothing itself. The one grouping it does is presentation: the
 * day entries arrive in date order for the whole period, and MyHR prices a day by its rate type, so
 * they are shown under one heading per rate type, in the order the two options appear on the form.
 *
 * The earnings figure belongs to the `Earnings` segment, so this one prints none: a total under a
 * report table would read as that table's (`docs/design/report.md`).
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

// The Earnings segment's standby widths: the longest date, `Wednesday`, and the hours figure
// with its `Capped at 15h` badge before it, each plus the cell padding (see that segment's
// arithmetic). The badge precedes the figure so the figure keeps the column's right edge and
// capped rows align with the uncapped ones.
const STANDBY_COLUMNS: DataDisplayColumn[] = [
  { key: 'date', label: 'Date', width: 112, align: 'start', figure: true },
  { key: 'dayLabel', label: 'Day', width: 104, align: 'start' },
  { key: 'hours', label: 'Hours', width: 144, align: 'end', figure: true }
]

const OVERTIME_COLUMNS: DataDisplayColumn[] = [
  { key: 'date', label: 'Date', width: 96, align: 'start', figure: true },
  { key: 'option', label: 'Option', align: 'start' },
  { key: 'hours', label: 'Hours', width: 132, align: 'end', figure: true }
]

/**
 * The day entries per rate type. A group with no day is left out rather than shown empty: a short
 * period can price every day at the same rate, and an empty table would read as a calculation that
 * forgot the others.
 */
const standbyGroups = computed(() =>
  STANDBY_RATE_TYPES.map((rateType) => ({
    rateType,
    option: standbyOptionLabel(rateType),
    rows: (report.value?.standbyLines ?? [])
      .filter((line) => line.rateType === rateType)
      .map((line) => ({ ...line, date: formatDate(line.date), hours: plainDecimalText(line.hours) }))
  })).filter((group) => group.rows.length > 0)
)

const overtimeRows = computed(() =>
  (report.value?.overtimeLines ?? []).map((line) => ({
    ...line,
    key: `${line.date}-${line.isAllowanceEntry ? line.allowancePercentage ?? 'allowance' : 'base'}`,
    date: formatDate(line.date),
    option: overtimeOptionLabel(line),
    hours: plainDecimalText(line.hours)
  }))
)

const handover = computed(() =>
  report.value === undefined
    ? ''
    : `${formatDateTime(report.value.periodStart)} → ${formatDateTime(report.value.periodEnd)}`
)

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

        <section
          v-for="group in standbyGroups"
          :key="group.rateType"
          class="app-group"
          :data-test="`standby-${group.rateType}`"
        >
          <h2 class="app-group__heading">
            Standby: {{ group.option }}
          </h2>
          <p class="app-group__hint">
            {{ group.rows.length }} standby {{ group.rows.length === 1 ? 'day' : 'days' }} ·
            {{ STANDBY_PLAN }} · {{ group.option }}
          </p>

          <AppDataDisplay
            :columns="STANDBY_COLUMNS"
            :rows="group.rows"
            row-key="date"
          >
            <template #cell-hours="{ row }">
              <AppBadge
                v-if="row.capped"
                tone="attention"
                label="Capped at 15h"
              />
              {{ row.hours }}
            </template>
          </AppDataDisplay>
        </section>

        <section class="app-group">
          <h2 class="app-group__heading">
            Overtime
          </h2>
          <p class="app-group__hint">
            One line per date, option and allowance percentage · {{ OVERTIME_PLAN }}
          </p>

          <AppDataDisplay
            data-test="overtime-lines"
            :columns="OVERTIME_COLUMNS"
            :rows="overtimeRows"
            row-key="key"
            :empty="overtimeRows.length === 0 ? 'No overtime in this period.' : undefined"
          />
        </section>
      </template>
    </div>

    <ReportWalkSheet
      v-if="open && report"
      :report="report"
    />
  </section>
</template>
