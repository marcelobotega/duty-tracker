<script setup lang="ts">
import { computed } from 'vue'
import AppAlert from '~/components/AppAlert.vue'
import AppBadge from '~/components/AppBadge.vue'
import AppButton from '~/components/AppButton.vue'
import AppDataDisplay from '~/components/AppDataDisplay.vue'
import { useEarnings } from '~/composables/useEarnings'
import type { DataDisplayColumn } from '~/types/data-display'
import { formatDate } from '~/utils/dates'
import { plainDecimalText } from '~/utils/decimal'

/**
 * The `Earnings` segment (#610): the standby display, the incident subtotals and the one pinned
 * total at the workspace's bottom edge.
 *
 * The screen prints the operation's answer and adds no figure of its own: every standby line's
 * hours and amount, every incident's overtime summary and subtotal, and the grand total the domain
 * rounded. A standby subtotal or a second incident total would be a figure the calculation never
 * produced (`docs/design/screens.md` § The period workspace).
 */
const props = defineProps<{ periodId: number }>()

const { earnings, pending, error, refetch } = useEarnings(() => props.periodId)

// The fixed widths carry the longest line each column prints — a two-digit day's date
// (`25 May 2026`), `Wednesday`, and the hours figure with its `Capped at 15h` badge before it
// on one line — plus the cell padding; narrower, and the cell truncates with an ellipsis instead
// of widening. `app/README.md` § The renderer has the width arithmetic. The badge
// precedes the figure so the figure keeps the column's right edge and capped rows align with
// the uncapped ones.
const STANDBY_COLUMNS: DataDisplayColumn[] = [
  { key: 'date', label: 'Date', width: 112, align: 'start', figure: true },
  { key: 'dayLabel', label: 'Day', width: 104, align: 'start' },
  { key: 'compensationLabel', label: 'Compensation', align: 'start' },
  { key: 'hours', label: 'Hours', width: 144, align: 'end', figure: true },
  { key: 'amount', label: 'Amount', width: 96, align: 'end', figure: true }
]

const INCIDENT_COLUMNS: DataDisplayColumn[] = [
  { key: 'incidentName', label: 'Incident', align: 'start' },
  { key: 'hoursSummary', label: 'Overtime', width: 220, align: 'start' },
  { key: 'subtotal', label: 'Subtotal', width: 96, align: 'end', figure: true }
]

const standbyRows = computed(() =>
  (earnings.value?.standbyLines ?? []).map((line) => ({
    ...line,
    date: formatDate(line.date),
    hours: plainDecimalText(line.hours)
  }))
)

const incidentRows = computed(() => earnings.value?.incidentLines ?? [])
</script>

<template>
  <section
    class="app-segment app-segment--earnings"
    data-test="period-earnings"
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
        title="The earnings could not be calculated"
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

      <template v-else-if="earnings">
        <section class="app-group">
          <h2 class="app-group__heading">
            Standby
          </h2>
          <p class="app-group__hint">
            {{ standbyRows.length }}
            {{ standbyRows.length === 1 ? 'day' : 'days' }} · on-call percentages by day type
          </p>

          <AppDataDisplay
            data-test="standby-lines"
            :columns="STANDBY_COLUMNS"
            :rows="standbyRows"
            row-key="date"
            empty="No standby days in this period."
          >
            <template #cell-hours="{ row }">
              <AppBadge
                v-if="row.capped"
                tone="attention"
                label="Capped at 15h"
              />
              {{ row.hours }}
            </template>
            <template #cell-amount="{ row }">
              €{{ row.amount }}
            </template>
          </AppDataDisplay>
        </section>

        <section class="app-group">
          <h2 class="app-group__heading">
            Incidents
          </h2>
          <p class="app-group__hint">
            {{ incidentRows.length }}
            {{ incidentRows.length === 1 ? 'incident' : 'incidents' }} · overtime, priced
          </p>

          <AppDataDisplay
            :data-test="incidentRows.length === 0 ? 'no-incidents' : 'incident-lines'"
            :columns="INCIDENT_COLUMNS"
            :rows="incidentRows"
            row-key="incidentId"
            empty="No incidents in this period."
          >
            <template #cell-subtotal="{ row }">
              €{{ row.subtotal }}
            </template>
          </AppDataDisplay>
        </section>
      </template>
    </div>

    <footer
      v-if="earnings"
      class="app-pinned-total"
      data-test="grand-total"
    >
      <div class="app-pinned-total__inner">
        <span class="app-pinned-total__label">
          Grand total (bruto) · standby plus incidents, as the calculation rounded it
        </span>
        <span class="app-pinned-total__figure">€{{ earnings.grandTotal }}</span>
      </div>
    </footer>
  </section>
</template>
