<script setup lang="ts">
import { computed } from 'vue'
import type { OnCallPeriod } from '~/contract/on-call-period'
import AppBadge from '~/components/AppBadge.vue'
import AppButton from '~/components/AppButton.vue'
import AppSegmentedControl from '~/components/AppSegmentedControl.vue'
import OnCallPeriodStatusBadge from '~/components/OnCallPeriodStatusBadge.vue'
import { formatDate, formatDateTime, periodStatus } from '~/utils/dates'

/**
 * The period workspace's header (#610, #611, #613): the range, the exact handover, the one state
 * badge, the segment's actions and the only navigation inside a period. `Report` swaps the incident
 * action for `Copy for MyHR` and `Enter in MyHR`, the walk's keyboard-first primary control. The
 * copy is the same answer as JSON, for the MyHR extension's paste.
 *
 * It is one component because `Current` and `/oncall/:id` are one workspace: the current screen
 * resolves which period is current, this draws it, and the segment control is what tells the two
 * pages where a chosen segment lives. Without a period it draws the destination's own title — the
 * empty state's header — and offers no segment control, because there is nothing to navigate.
 */
const props = withDefaults(
  defineProps<{
    /** The period the header draws; absent while no current period exists or the read is pending. */
    period?: OnCallPeriod
    /** The business clock; `null` until it answered, so a status is never guessed. */
    now: string | null
    /** The segment name the control shows as checked. */
    selected: string
    /** The report segment's answer is loaded, so there is something to copy for MyHR. */
    canCopy?: boolean
    /** The title and line the header carries when there is no period to draw. */
    heading?: string
    subheading?: string
  }>(),
  { period: undefined, canCopy: false, heading: '', subheading: '' }
)

const emit = defineEmits<{
  select: [name: string]
  log: []
  walk: []
  copy: []
  edit: []
}>()

/** The workspace's three child routes, in the order the control offers them. */
const SEGMENTS = [
  { value: 'period', label: 'Incidents' },
  { value: 'period-earnings', label: 'Earnings' },
  { value: 'period-report', label: 'Report' }
] as const

const status = computed(() =>
  props.period === undefined || props.now === null
    ? null
    : periodStatus(props.period.startDateTime, props.period.endDateTime, props.now)
)

const range = computed(() =>
  props.period === undefined
    ? ''
    : `${formatDate(props.period.startDateTime)} – ${formatDate(props.period.endDateTime)}`
)

const handover = computed(() =>
  props.period === undefined
    ? ''
    : `${formatDateTime(props.period.startDateTime)} → ${formatDateTime(props.period.endDateTime)}`
)
</script>

<template>
  <header class="app-workspace__header">
    <div class="app-workspace__title-row">
      <div class="app-workspace__title">
        <div class="app-workspace__heading">
          <h1 class="app-workspace__range">
            {{ period === undefined ? heading : range }}
          </h1>
          <OnCallPeriodStatusBadge
            v-if="status"
            :status="status"
          />
          <AppBadge
            v-if="period?.imported"
            tone="neutral"
          >
            incident.io
          </AppBadge>
        </div>
        <p class="app-workspace__handover">
          {{ period === undefined ? subheading : `Handover ${handover}` }}
        </p>
      </div>

      <div class="app-workspace__actions">
        <AppButton
          v-if="period && selected === 'period-report'"
          icon="copy"
          data-test="copy-for-myhr"
          :disabled="!canCopy"
          @click="emit('copy')"
        >
          Copy for MyHR
        </AppButton>
        <AppButton
          v-if="period && selected === 'period-report'"
          variant="primary"
          icon="report"
          data-test="enter-in-myhr"
          @click="emit('walk')"
        >
          Enter in MyHR
        </AppButton>
        <AppButton
          v-if="period && selected === 'period'"
          variant="primary"
          icon="create"
          data-test="log-incident"
          @click="emit('log')"
        >
          Log incident
        </AppButton>
        <AppButton
          v-if="period"
          icon="edit"
          data-test="edit-period"
          @click="emit('edit')"
        >
          Edit
        </AppButton>
      </div>
    </div>

    <AppSegmentedControl
      v-if="period"
      label="The period’s segments"
      :items="SEGMENTS"
      :value="selected"
      @change="(name: string) => emit('select', name)"
    />
  </header>
</template>
