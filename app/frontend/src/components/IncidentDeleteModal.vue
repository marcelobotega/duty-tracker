<script setup lang="ts">
import { computed } from 'vue'
import type { Incident } from '~/contract/incident'
import AppButton from '~/components/AppButton.vue'
import AppDialog from '~/components/AppDialog.vue'
import { formatDateTime } from '~/utils/dates'

/**
 * The confirmation an incident's delete asks for (#501). It names the incident and its window,
 * because the row's other controls sit next to it and a delete has no undo.
 *
 * It is `AppDialog` at the `compact` width, like the incident sheet it opens over (#609): the two
 * share one top layer, so the confirmation is always the surface on top.
 */
const props = defineProps<{
  open: boolean
  incident: Incident | null
  pending: boolean
}>()

const emit = defineEmits<{ close: [], confirm: [] }>()

const isOpen = computed({
  get: () => props.open,
  set: (open: boolean) => {
    if (!open) {
      emit('close')
    }
  }
})
</script>

<template>
  <AppDialog
    v-model:open="isOpen"
    title="Delete incident"
    size="compact"
    :dismissible="!pending"
  >
    <p
      v-if="incident"
      class="text-12 text-ink"
    >
      This permanently deletes
      <strong>{{ incident.name }}</strong>
      ({{ formatDateTime(incident.startDateTime) }}–{{ formatDateTime(incident.endDateTime) }})
      from the period. Its overtime goes with it, and this action cannot be undone.
    </p>

    <template #footer>
      <AppButton
        variant="ghost"
        :disabled="pending"
        @click="emit('close')"
      >
        Cancel
      </AppButton>
      <AppButton
        variant="destructive"
        :loading="pending"
        autofocus
        data-test="incident-delete-confirm"
        @click="emit('confirm')"
      >
        Delete
      </AppButton>
    </template>
  </AppDialog>
</template>
