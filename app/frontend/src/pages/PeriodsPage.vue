<script setup lang="ts">
import { computed, ref, type ComponentPublicInstance } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import type { OnCallPeriod } from '~/contract/on-call-period'
import AppAlert from '~/components/AppAlert.vue'
import AppBadge from '~/components/AppBadge.vue'
import AppButton from '~/components/AppButton.vue'
import AppDataDisplay from '~/components/AppDataDisplay.vue'
import AppMenu from '~/components/AppMenu.vue'
import OnCallPeriodDeleteModal from '~/components/OnCallPeriodDeleteModal.vue'
import OnCallPeriodStatusBadge from '~/components/OnCallPeriodStatusBadge.vue'
import { useOnCallPeriods, type OnCallPeriodSort } from '~/composables/useOnCallPeriods'
import { usePeriodSheet } from '~/composables/usePeriodSheet'
import type { DataDisplayColumn, DataDisplaySort } from '~/types/data-display'
import { formatDate, formatDateTime } from '~/utils/dates'

/**
 * `/periods` (#611): every period, scheduled, active and ended, as one ledger.
 *
 * The list is complete — the question "where is my next period" and "what did I do in November"
 * are the same screen — and newest first by default. Sorting is the `Start ▾` column header: there
 * is no sort select above the table, and the display never sorts on its own, it asks for the order
 * the operation applies.
 *
 * The list loads in pages under the sticky header and the screen never paginates: no pager, no page
 * count, no "12 of 47". The start cell's link stretches over the whole row, and its `…` menu,
 * revealed on hover, holds `Open`, `Edit…` and `Delete…`, so a correction opens the period sheet
 * over the list and a deletion
 * loses no place. There is no money column: earnings are one calculation each, one click in, on the
 * segment that prints them.
 */
const router = useRouter()
const { openCreate, openEdit } = usePeriodSheet()

const sort = ref<OnCallPeriodSort>('newest')

const {
  periods,
  pending,
  error,
  hasMore,
  hasLoaded,
  loadNext,
  sentinelRef,
  nowError,
  retryNow,
  statusOf,
  deletion: {
    open: deleteOpen,
    period: deletingPeriod,
    pending: deletePending,
    request: requestDelete,
    close: closeDelete,
    confirm: confirmDelete
  }
} = useOnCallPeriods({ sort })

const displaySort = computed<DataDisplaySort>(() => ({
  key: 'startLabel',
  direction: sort.value === 'newest' ? 'descending' : 'ascending'
}))

const COLUMNS: DataDisplayColumn[] = [
  { key: 'startLabel', label: 'Start', width: 150, align: 'start', sortable: true },
  { key: 'endLabel', label: 'End', width: 150, align: 'start' },
  { key: 'status', label: 'Status', width: 110, align: 'start' },
  { key: 'holidaysLabel', label: 'Holidays', align: 'start' }
]

const ROW_ACTIONS = [
  { value: 'open', label: 'Open' },
  { value: 'edit', label: 'Edit…' },
  { value: 'delete', label: 'Delete…', destructive: true }
] as const

/**
 * The rows the display draws: the stored period plus the three printed values. The display uses a
 * row's own property for a cell's tooltip, so the formatted text is part of the row rather than
 * something only the slot knows.
 */
const rows = computed(() =>
  periods.value.map((period) => ({
    ...period,
    status: statusOf(period),
    startLabel: formatDateTime(period.startDateTime),
    endLabel: formatDateTime(period.endDateTime),
    holidaysLabel:
      (period.holidays ?? [])
        .map((holiday) => holiday.name || `Holiday ${formatDate(holiday.date)}`)
        .join(', ') || undefined
  }))
)

function toggleSort(): void {
  sort.value = sort.value === 'newest' ? 'oldest' : 'newest'
}

function onRowAction(value: string, period: OnCallPeriod): void {
  switch (value) {
    case 'open':
      void router.push({ name: 'period', params: { id: period.id } })

      return
    case 'edit':
      openEdit(period)

      return
    default:
      requestDelete(period)
  }
}

/**
 * The infinite list watches its sentinel ref; a function ref is how the template hands the element
 * over without the compiler mistaking the setup binding for an unused variable.
 */
function setSentinel(element: Element | ComponentPublicInstance | null): void {
  sentinelRef.value = element instanceof HTMLElement ? element : null
}
</script>

<template>
  <div class="app-page">
    <header class="app-page__header">
      <h1 class="app-page__title">
        Periods
      </h1>
      <div class="app-page__actions">
        <AppButton
          variant="primary"
          icon="create"
          @click="openCreate"
        >
          New period
        </AppButton>
      </div>
    </header>

    <AppAlert
      v-if="nowError"
      tone="err"
      title="The clock could not be read"
      description="Nothing can be labelled until it answers."
      data-test="clock-error"
    >
      <template #actions>
        <AppButton
          icon="refresh"
          @click="() => retryNow()"
        >
          Try again
        </AppButton>
      </template>
    </AppAlert>

    <!-- Only the ledger's first read replaces the table. A reload after sorting keeps the header
         — and the sort control that has focus — mounted while the new page arrives. -->
    <p
      v-if="pending && periods.length === 0 && !hasLoaded"
      class="app-loading"
    >
      Loading…
    </p>

    <AppAlert
      v-else-if="error && periods.length === 0"
      tone="err"
      title="The periods could not be read"
      :description="error.message"
      data-test="periods-error"
    >
      <template #actions>
        <AppButton
          icon="refresh"
          @click="loadNext"
        >
          Try again
        </AppButton>
      </template>
    </AppAlert>

    <div
      v-else-if="periods.length === 0 && !hasMore"
      class="app-empty"
      data-test="no-periods"
    >
      <p class="app-empty__title">
        No on-call periods yet
      </p>
      <p class="app-empty__description">
        A period is one handover to the next: Monday 14:00 to Monday 14:00. Create one and the
        ledger starts here.
      </p>
      <div class="app-empty__actions">
        <AppButton
          variant="primary"
          icon="create"
          @click="openCreate"
        >
          New period
        </AppButton>
      </div>
    </div>

    <template v-else>
      <AppAlert
        v-if="error && periods.length > 0"
        tone="err"
        title="More periods could not be read"
        :description="error.message"
        data-test="periods-page-error"
      >
        <template #actions>
          <AppButton
            icon="refresh"
            @click="loadNext"
          >
            Try again
          </AppButton>
        </template>
      </AppAlert>

      <AppDataDisplay
        :columns="COLUMNS"
        :rows="rows"
        row-key="id"
        :sort="displaySort"
        data-test="periods-display"
        @sort="toggleSort"
      >
        <template #cell-startLabel="{ row }">
          <RouterLink
            class="app-data-display__link app-periods-link"
            :to="`/oncall/${row.id}`"
          >
            {{ row.startLabel }}
          </RouterLink>
          <AppBadge
            v-if="row.imported"
            tone="neutral"
          >
            incident.io
          </AppBadge>
        </template>

        <template #cell-status="{ row }">
          <OnCallPeriodStatusBadge
            v-if="row.status"
            :status="row.status"
          />
          <template v-else>
            —
          </template>
        </template>

        <template #row-actions="{ row }">
          <AppMenu
            :label="`Actions for the period from ${row.startLabel}`"
            :items="ROW_ACTIONS"
            @action="(value: string) => onRowAction(value, row)"
          />
        </template>
      </AppDataDisplay>

      <p
        v-if="hasMore"
        class="app-loading"
      >
        Loading more…
      </p>

      <div
        :ref="setSentinel"
        class="app-sentinel"
      />
    </template>

    <OnCallPeriodDeleteModal
      :open="deleteOpen"
      :period="deletingPeriod"
      :pending="deletePending"
      @close="closeDelete"
      @confirm="confirmDelete"
    />
  </div>
</template>
