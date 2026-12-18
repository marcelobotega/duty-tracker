<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppButton from '~/components/AppButton.vue'
import AppDialog from '~/components/AppDialog.vue'
import OnCallPeriodDeleteModal from '~/components/OnCallPeriodDeleteModal.vue'
import OnCallPeriodForm from '~/components/OnCallPeriodForm.vue'
import { useOnCallPeriodDelete } from '~/composables/useOnCallPeriodDelete'
import { usePeriodSheet } from '~/composables/usePeriodSheet'

/**
 * The period sheet (#609): `New` and `Edit` are one surface, not a route. The geometry is
 * `AppDialog`'s (`large`, so the date/time pair and holiday rows breathe), and the header, the body and the footer are the contract's:
 * `Cancel` + `Create period` on a create, `Delete…` + `Save changes` on an edit, with the delete
 * confirmation a dialog on top.
 *
 * It is mounted once, in the shell, because two unrelated things open it: the workspace's `?edit`
 * flag, which asks for a period it has already read, and `New period`/`⌘N`, which has none. The
 * state is `usePeriodSheet`'s; this component is the surface around it.
 */
const { open, period, mode, close, setSavePending } = usePeriodSheet()
const route = useRoute()
const router = useRouter()

/** The three child routes of the workspace; leaving it is the same decision from any of them. */
const PERIOD_SEGMENTS = new Set(['period', 'period-earnings', 'period-report'])

/** What the body exposes: the footer presses it, the body owns the state. */
interface PeriodFormHandle {
  isSaving: () => boolean
  save: () => Promise<boolean>
}

const form = ref<PeriodFormHandle | null>(null)

const title = computed(() =>
  mode.value === 'create' ? 'New on-call period' : 'Edit on-call period'
)
const saving = computed(() => form.value?.isSaving() ?? false)

// `⌘N` reads this before it opens a create, so the flag is kept in step synchronously.
watch(saving, (isSaving) => setSavePending(isSaving), { flush: 'sync' })

/** The delete a period's edit offers, confirmation and all. */
const {
  open: deleteOpen,
  period: deletingPeriod,
  pending: deletePending,
  request: requestDeletePeriod,
  close: closeDelete,
  confirm: confirmDelete
} = useOnCallPeriodDelete({
  onDeleted: (deleted) => {
    close()

    // Only the workspace showing the deleted period has to leave: a delete asked for from the
    // ledger reloads the list instead, and navigating would throw the reader out of it. Edit is in
    // every segment's header, so all three of its routes count.
    if (PERIOD_SEGMENTS.has(String(route.name)) && route.params.id === String(deleted.id)) {
      void router.push('/')
    }
  }
})

/** The footer's primary control: a refused save keeps the sheet and its complaints up. */
async function submit(): Promise<void> {
  if (await form.value?.save()) {
    close()
  }
}

function requestDelete(): void {
  if (period.value !== null) {
    requestDeletePeriod(period.value)
  }
}
</script>

<template>
  <AppDialog
    v-model:open="open"
    :title="title"
    :dismissible="!saving"
    size="large"
  >
    <!-- Keyed by what it starts from: the next open is a fresh form, never the last one's values. -->
    <OnCallPeriodForm
      v-if="open"
      :key="period?.id ?? 'new'"
      ref="form"
      :mode="mode"
      :period="period"
    />

    <template #footer>
      <!-- Delete apart at the start edge; Cancel bordered secondary, all one height. -->
      <AppButton
        v-if="mode === 'edit'"
        variant="destructive"
        class="app-period-sheet__delete"
        :disabled="saving"
        data-test="period-delete"
        @click="requestDelete"
      >
        Delete…
      </AppButton>

      <AppButton
        variant="secondary"
        :disabled="saving"
        @click="close"
      >
        Cancel
      </AppButton>

      <AppButton
        variant="primary"
        :loading="saving"
        :disabled="saving"
        autofocus
        data-test="period-save"
        @click="submit"
      >
        {{ mode === 'create' ? 'Create period' : 'Save changes' }}
      </AppButton>
    </template>
  </AppDialog>

  <OnCallPeriodDeleteModal
    :open="deleteOpen"
    :period="deletingPeriod"
    :pending="deletePending"
    @close="closeDelete"
    @confirm="confirmDelete"
  />
</template>
