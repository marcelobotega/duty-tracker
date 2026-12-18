<script setup lang="ts">
import { computed, ref, watch, type ComponentPublicInstance } from 'vue'
import type { Incident } from '~/contract/incident'
import type { OnCallPeriod } from '~/contract/on-call-period'
import AppAlert from '~/components/AppAlert.vue'
import AppButton from '~/components/AppButton.vue'
import AppIcon from '~/components/AppIcon.vue'
import AppMenu from '~/components/AppMenu.vue'
import IncidentDeleteModal from '~/components/IncidentDeleteModal.vue'
import IncidentDialog from '~/components/IncidentDialog.vue'
import IncidentOvertimeSummary from '~/components/IncidentOvertimeSummary.vue'
import { useIncidentSheet } from '~/composables/useIncidentSheet'
import { useIncidents } from '~/composables/useIncidents'
import { formatDateTime } from '~/utils/dates'

/**
 * The period's incidents (#501): the card grid, the sheet that logs and edits one, and the
 * confirmation that deletes it. The list, the dialog's state and the three writes are
 * `useIncidents`'s; this component is the segment's body.
 *
 * A card grid rather than the ledger table (#604): incidents are few and unrelated, so a period
 * with one incident would otherwise strand a single 44 px row in an empty pane. Each card leads
 * with the incident glyph, then the window and the overtime the calculation claims for it — the
 * input an earnings and a report figure is built from. A window in the future is valid inside its
 * period, so every period offers the log action.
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

/**
 * A card's two actions behind the one compact `…` control in its footer, so the card offers Edit
 * and Delete without two buttons competing with the incident name.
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
 * The cards the grid draws: the stored incident plus the window as one line, which is both the
 * meta text and its tooltip.
 */
const rows = computed(() =>
  incidents.value.map((incident) => ({
    ...incident,
    window: `${formatDateTime(incident.startDateTime)} → ${formatDateTime(incident.endDateTime)}`
  }))
)

/** The grid has no header row to say what it lists; the count line above it does. */
const countLabel = computed(() =>
  incidents.value.length === 1 ? '1 incident' : `${incidents.value.length} incidents`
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

        <div
          v-if="incidents.length === 0"
          class="app-incident-empty"
          data-test="no-incidents"
        >
          <p class="app-incident-empty__text">
            No incidents logged for this period.
          </p>
          <AppButton
            icon="create"
            @click="openCreateDialog"
          >
            Log incident
          </AppButton>
        </div>

        <template v-else>
          <p class="app-incident-count">
            {{ countLabel }}
          </p>

          <ul class="app-incident-grid">
            <li
              v-for="row in rows"
              :key="row.id"
              class="app-incident-card"
            >
              <div class="app-incident-card__top">
                <span class="app-incident-card__icon">
                  <AppIcon name="incident" />
                </span>
                <button
                  type="button"
                  class="app-incident-name"
                  :data-test="`incident-row-${row.id}`"
                  :title="row.name"
                  @click.stop="openEditDialog(row)"
                >
                  {{ row.name }}
                </button>
              </div>

              <span
                class="app-incident-card__window"
                :title="row.window"
              >
                <AppIcon name="clock" />
                <span class="app-incident-card__window-text">{{ row.window }}</span>
              </span>

              <div class="app-incident-card__footer">
                <IncidentOvertimeSummary :incident-id="row.id" />
                <AppMenu
                  :label="`Actions for ${row.name}`"
                  :items="ROW_ACTIONS"
                  @action="(value: string) => onRowAction(value, row)"
                />
              </div>
            </li>

            <li class="app-incident-add">
              <button
                type="button"
                class="app-incident-add__button"
                @click="openCreateDialog"
              >
                <AppIcon name="create" />
                Log incident
              </button>
            </li>
          </ul>
        </template>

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
