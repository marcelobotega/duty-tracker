<script setup lang="ts">
import { computed, ref, watch, type ComponentPublicInstance } from 'vue'
import type { Incident } from '~/contract/incident'
import type { OnCallPeriod } from '~/contract/on-call-period'
import AppAlert from '~/components/AppAlert.vue'
import AppButton from '~/components/AppButton.vue'
import AppDataDisplay from '~/components/AppDataDisplay.vue'
import AppMenu from '~/components/AppMenu.vue'
import IncidentDeleteModal from '~/components/IncidentDeleteModal.vue'
import IncidentDialog from '~/components/IncidentDialog.vue'
import IncidentOvertimeSummary from '~/components/IncidentOvertimeSummary.vue'
import { useIncidentSheet } from '~/composables/useIncidentSheet'
import { useIncidents } from '~/composables/useIncidents'
import type { DataDisplayColumn } from '~/types/data-display'
import { formatDateTime } from '~/utils/dates'

/**
 * The period's incidents (#501): the designed display, the sheet that logs and edits one, and the
 * confirmation that deletes it. The list, the dialog's state and the three writes are
 * `useIncidents`'s; this component is the segment's body.
 *
 * A window in the future is valid inside its period, so every period offers the log action. Each row
 * shows the overtime the calculation claims for it — the input an earnings and a report figure is
 * built from.
 */
const props = defineProps<{
  period: OnCallPeriod
  /** Set when the tray's "Log incident" (#506) asked for the sheet with `?incident=new`. */
  autoOpenCreate?: boolean
}>()

const emit = defineEmits<{
  /** The request is consumed, whether or not the dialog opened; the screen can drop its query. */
  opened: []
}>()

const {
  incidents,
  pending,
  error,
  hasMore,
  loadNext,
  sentinelRef,
  dialogOpen,
  dialogKey,
  dialogMode,
  editingIncident,
  deleteModalOpen,
  deletingIncident,
  deletePending,
  openCreateDialog,
  openEditDialog,
  closeDialog,
  openDeleteModal,
  closeDeleteModal,
  save,
  remove
} = useIncidents(props.period.id)

const { request } = useIncidentSheet()

const columns: DataDisplayColumn[] = [
  // The name takes the flexible remainder; the two figures get the room their text needs
  // instead of splitting the leftovers equally with it.
  { key: 'name', label: 'Incident', align: 'start' },
  { key: 'window', label: 'Window', width: 280, align: 'start' },
  { key: 'overtime', label: 'Overtime', width: 180, align: 'start' }
]

/**
 * A row's two actions behind the one control the actions column is dimensioned for
 * (`docs/design/data-display.md` § Anatomy: a 44 px column holding one 32 px compact control).
 * Two buttons in that column stack and push the row past its 44 px.
 */
const ROW_ACTIONS = [
  { value: 'edit', label: 'Edit…' },
  { value: 'delete', label: 'Delete…', destructive: true }
] as const

function onRowAction(value: string, incident: Incident): void {
  if (value === 'edit') {
    openEditDialog(incident)

    return
  }

  openDeleteModal(incident)
}

/**
 * The rows the display draws: the stored incident plus the window as one line. The display uses a
 * row's own property for a cell's tooltip, so the derived window is part of the row rather than
 * something only the slot knows.
 */
const rows = computed(() =>
  incidents.value.map((incident) => ({
    ...incident,
    window: `${formatDateTime(incident.startDateTime)} → ${formatDateTime(incident.endDateTime)}`
  }))
)

/**
 * A request to open the sheet — the header's `Log incident`, the tray's query flag, or both — opens
 * the create dialog and consumes the request, so a reload never fires it again.
 */
function openRequested(): void {
  openCreateDialog()
  emit('opened')
}

// The request counter is module state, so a fresh list starts at whatever the last screen left it
// on. It is the increment that matters, never the value: a mount must not reopen the sheet.
const answeredRequest = ref(request.value)

watch(request, (next) => {
  if (next <= answeredRequest.value) {
    return
  }

  answeredRequest.value = next
  openRequested()
})

watch(
  () => props.autoOpenCreate,
  (asked, previous) => {
    if (asked === true && previous !== true) {
      openRequested()
    }
  },
  { immediate: true }
)

/** The row the confirmation is about; the id is read from it rather than from the template. */
function confirmDelete(): Promise<void> {
  const incident = deletingIncident.value

  return incident === null ? Promise.resolve() : remove(incident.id)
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
  <section
    class="app-segment"
    data-test="incidents"
  >
    <div class="app-segment__body">
      <p
        v-if="pending && incidents.length === 0"
        class="app-loading"
      >
        Loading…
      </p>

      <AppAlert
        v-else-if="error && incidents.length === 0"
        tone="err"
        title="The incidents could not be read"
        :description="error.message"
      />

      <template v-else>
        <AppAlert
          v-if="error && incidents.length > 0"
          tone="err"
          title="More incidents could not be read"
          :description="error.message"
          data-test="incidents-page-error"
        >
          <template #actions>
            <AppButton
              icon="refresh"
              data-test="incidents-retry"
              @click="loadNext"
            >
              Try again
            </AppButton>
          </template>
        </AppAlert>

        <AppDataDisplay
          :data-test="incidents.length === 0 ? 'no-incidents' : 'incidents-display'"
          :columns="columns"
          :rows="rows"
          row-key="id"
          :empty="incidents.length === 0 ? 'No incidents logged for this period.' : undefined"
        >
          <template #cell-name="{ row }">
            <button
              type="button"
              class="app-incident-name"
              :data-test="`incident-row-${row.id}`"
              @click.stop="openEditDialog(row)"
            >
              {{ row.name }}
            </button>
          </template>

          <template #cell-overtime="{ row }">
            <IncidentOvertimeSummary :incident-id="row.id" />
          </template>

          <template #row-actions="{ row }">
            <AppMenu
              :label="`Actions for ${row.name}`"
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
    </div>

    <IncidentDialog
      v-if="dialogOpen"
      :key="dialogKey"
      :mode="dialogMode"
      :incident="editingIncident"
      :period="period"
      :save="save"
      @close="closeDialog"
    />

    <IncidentDeleteModal
      :open="deleteModalOpen"
      :incident="deletingIncident"
      :pending="deletePending"
      @close="closeDeleteModal"
      @confirm="confirmDelete"
    />
  </section>
</template>
