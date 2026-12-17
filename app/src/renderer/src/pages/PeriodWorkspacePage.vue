<script setup lang="ts">
import { computed, watch } from 'vue'
import { RouterView, useRoute, useRouter } from 'vue-router'
import AppAlert from '~/components/AppAlert.vue'
import AppButton from '~/components/AppButton.vue'
import PeriodWorkspaceHeader from '~/components/PeriodWorkspaceHeader.vue'
import { useIncidentSheet } from '~/composables/useIncidentSheet'
import { useMyhrCopy } from '~/composables/useMyhrCopy'
import { useNow } from '~/composables/useNow'
import { useOnCallPeriod } from '~/composables/useOnCallPeriod'
import { usePeriodSheet } from '~/composables/usePeriodSheet'
import { useReportWalk } from '~/composables/useReportWalk'
import { periodStatus } from '~/utils/dates'

/**
 * `/oncall/:id(\d+)` (#610): one workspace with a segment control, not nested screens behind back
 * buttons.
 *
 * The header carries the range, the exact handover, the one state badge and the segment's actions;
 * the `Incidents` | `Earnings` | `Report` control is the only navigation inside it. The segments are
 * child routes, so a reload, the tray and a deep link land on one, and no segment has a header of
 * its own. The header itself is `PeriodWorkspaceHeader`, shared with `Current` (#611).
 *
 * `Edit` is not a route: it opens the period sheet, and `?edit` is the deep link the map names.
 * `Log incident` asks the mounted incidents segment to open its sheet through `useIncidentSheet`,
 * because the action is the header's and the list's state is the segment's. `Enter in MyHR` opens
 * the walk the mounted report segment draws from its own answer, and `Copy for MyHR` asks the same
 * segment's answer for the clipboard through `useMyhrCopy`.
 */
const route = useRoute()
const router = useRouter()

const periodId = computed(() => Number(route.params.id))
const showsIncidents = computed(() => route.name === 'period')

const { period, pending, error, refetch } = useOnCallPeriod(periodId)
const { now, error: nowError, retry: retryNow } = useNow()
const { openCreate: openIncident } = useIncidentSheet()
const { openWalk, close: closeWalk } = useReportWalk()
const { copy, ready: copyReady } = useMyhrCopy()

const selectedSegment = computed(() => (route.name === undefined ? 'period' : String(route.name)))

function selectSegment(name: string): void {
  void router.push({ name, params: { id: route.params.id } })
}

const status = computed(() =>
  period.value === undefined || now.value === null
    ? null
    : periodStatus(period.value.startDateTime, period.value.endDateTime, now.value)
)

/**
 * A scheduled period cannot hold an incident yet, so its header offers no action for one. An unread
 * clock does not hide the display or the action: the incident segment waits for the clock itself.
 */
const canLog = computed(() => status.value !== 'scheduled')

const { openEdit } = usePeriodSheet()

/**
 * `?edit` is the deep link the route map names: the flag asks for the sheet on the period already
 * on screen, and is cleared as soon as the sheet is open, so a reload or a later visit does not
 * reopen it.
 */
watch(
  () => [route.query.edit, period.value] as const,
  ([edit, loaded]) => {
    if (edit === undefined || loaded === undefined) {
      return
    }

    openEdit(loaded)

    const query = { ...route.query }
    delete query.edit

    void router.replace({ query })
  },
  { immediate: true }
)

/**
 * Leaving `Report` closes the walk: the sheet reads that segment's answer and a walk is not a
 * promise to resume later.
 */
watch(
  () => route.name,
  (name) => {
    if (name !== 'period-report') {
      closeWalk()
    }
  }
)

function edit(): void {
  if (period.value !== undefined) {
    openEdit(period.value)
  }
}
</script>

<template>
  <div class="app-workspace">
    <PeriodWorkspaceHeader
      :period="period"
      :now="now"
      :selected="selectedSegment"
      :can-log="showsIncidents && canLog"
      :can-copy="copyReady"
      @select="selectSegment"
      @log="openIncident"
      @walk="openWalk"
      @copy="copy"
      @edit="edit"
    />

    <div class="app-workspace__body">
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

      <p
        v-if="pending"
        class="app-loading"
      >
        Loading…
      </p>

      <AppAlert
        v-else-if="error"
        tone="err"
        title="The period could not be read"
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

      <RouterView
        v-else
        v-slot="{ Component }"
      >
        <component
          :is="Component"
          :now="now"
          :period-id="periodId"
        />
      </RouterView>
    </div>
  </div>
</template>
