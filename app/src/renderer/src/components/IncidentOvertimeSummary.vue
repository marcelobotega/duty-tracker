<script setup lang="ts">
import { computed } from 'vue'
import { useIncidentOvertime } from '~/composables/useIncidentOvertime'
import { overtimeRefusal } from '~/utils/overtime'

/**
 * The overtime one incident contributes, as the display's Overtime cell (#501).
 *
 * The segments are the calculation's answer, read per incident (`incidents:calculate`), which
 * carries the summary sentence itself — the window prints it and builds nothing. A refusal is the
 * row's to show: an incident
 * wholly inside working hours is a valid row the calculation will not price, and the domain's
 * `All hours fall within working hours` is an explanation a reader would not get from a toast.
 */
const props = defineProps<{ incidentId: number }>()

const { overtime, pending, error } = useIncidentOvertime(props.incidentId)

const summary = computed(() => overtime.value?.hoursSummary ?? '')

const refusal = computed(() => overtimeRefusal(error.value))

/**
 * The one sentence the cell shows, also used as its tooltip: a 32 px row truncates rather than
 * wraps, so the full summary has to stay readable without widening the column.
 */
const message = computed(() => {
  if (pending.value) {
    return 'Calculating overtime…'
  }

  if (refusal.value !== null) {
    return refusal.value
  }

  if (error.value !== null) {
    return `The overtime could not be calculated: ${error.value.message}`
  }

  return summary.value === '' ? 'No overtime was calculated for this incident.' : summary.value
})
</script>

<template>
  <span
    class="app-incident-overtime"
    data-test="incident-overtime"
    :title="message"
  >
    {{ message }}
  </span>
</template>
