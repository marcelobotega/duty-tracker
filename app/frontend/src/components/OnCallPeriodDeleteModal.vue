<script setup lang="ts">
import { computed } from 'vue'
import type { OnCallPeriod } from '~/contract/on-call-period'
import AppButton from '~/components/AppButton.vue'
import AppDialog from '~/components/AppDialog.vue'
import { formatDate } from '~/utils/dates'

/**
 * The confirmation every period delete asks for (#500). It names the range being removed and says
 * what the cascade takes with it, because the store deletes the period's incidents and holidays in
 * the same statement and there is no undo.
 *
 * It is `AppDialog` at the `compact` width, so it lives in the same top layer as the period sheet
 * and stacks above it — a confirmation painted under the sheet it was opened
 * from could not be seen or pressed (#609).
 */
const props = defineProps<{
  open: boolean
  period: OnCallPeriod | null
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

const range = computed(() => {
  if (props.period === null) {
    return ''
  }

  return `${formatDate(props.period.startDateTime)} to ${formatDate(props.period.endDateTime)}`
})
</script>

<template>
  <AppDialog
    v-model:open="isOpen"
    title="Delete period?"
    size="compact"
    :dismissible="!pending"
  >
    <p v-if="period">
      This permanently deletes the on-call period from
      <strong>{{ range }}</strong>, together with its holidays and incidents. This cannot be undone.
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
        data-test="period-delete-confirm"
        @click="emit('confirm')"
      >
        Delete period
      </AppButton>
    </template>
  </AppDialog>
</template>
