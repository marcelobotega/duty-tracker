<script setup lang="ts">
import { useRouter } from 'vue-router'
import AppAlert from '~/components/AppAlert.vue'
import AppButton from '~/components/AppButton.vue'
import IncidentSection from '~/components/IncidentSection.vue'
import PeriodWorkspaceHeader from '~/components/PeriodWorkspaceHeader.vue'
import { useIncidentSheet } from '~/composables/useIncidentSheet'
import { useOnCallPeriods } from '~/composables/useOnCallPeriods'
import { usePeriodSheet } from '~/composables/usePeriodSheet'

/**
 * `/` (#611): the workspace of the period the handover is in, or of the one that starts next.
 *
 * It is the same workspace the `/oncall/:id` route draws — one header, one segment control, one
 * incidents display — because `Current` is a shortcut to a period, not a second screen that
 * summarises it. The recent-past strip and the Calendar-feed button left with the route map: the
 * ledger is its own destination and the feed is a Settings pane.
 *
 * Choosing another segment leaves `Current` for the period it names: `/oncall/:id` is the address a
 * reload, the tray and a deep link land on, so the segment control pushes there rather than growing
 * a second set of child routes under `/`.
 */
const router = useRouter()

const { openCreate, openEdit } = usePeriodSheet()
const { openCreate: openIncident } = useIncidentSheet()

const {
  periods,
  currentPeriod,
  currentLookupComplete,
  pending,
  error,
  loadNext,
  now,
  nowError,
  retryNow
} = useOnCallPeriods({ findCurrent: true })

function selectSegment(name: string): void {
  const period = currentPeriod.value

  if (period === null) {
    return
  }

  void router.push({ name, params: { id: period.id } })
}

function edit(): void {
  const period = currentPeriod.value

  if (period !== null) {
    openEdit(period)
  }
}
</script>

<template>
  <div
    class="app-workspace"
    data-test="current-workspace"
  >
    <PeriodWorkspaceHeader
      :period="currentPeriod ?? undefined"
      :now="now"
      selected="period"
      heading="Current"
      subheading="The period the handover is in, or the one that starts next"
      @select="selectSegment"
      @log="openIncident"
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
        v-if="!nowError && pending && periods.length === 0"
        class="app-loading"
      >
        Loading…
      </p>

      <!-- A page that fails after earlier ones landed still hides the answer: the walk stopped
           before it reached the active period, so the failure stays visible and offers the read
           again rather than letting the rows already read pass for the whole list. -->
      <AppAlert
        v-else-if="!nowError && error"
        tone="err"
        title="The periods could not be read"
        :description="error.message"
        data-test="current-error"
      >
        <template #actions>
          <AppButton
            icon="refresh"
            @click="() => loadNext()"
          >
            Try again
          </AppButton>
        </template>
      </AppAlert>

      <div
        v-else-if="!nowError && currentLookupComplete && currentPeriod === null"
        class="app-empty"
        data-test="no-current-period"
      >
        <p class="app-empty__title">
          No on-call period yet
        </p>
        <p class="app-empty__description">
          Create one and it becomes the current period here. A period is one handover to the next:
          Monday 14:00 to Monday 14:00.
        </p>
        <div class="app-empty__actions">
          <AppButton
            variant="primary"
            icon="create"
            @click="openCreate"
          >
            New period
          </AppButton>
          <AppButton
            variant="secondary"
            icon="browse"
            to="/periods"
          >
            Browse periods
          </AppButton>
        </div>
      </div>

      <IncidentSection
        v-else-if="currentPeriod"
        :key="currentPeriod.id"
        :period="currentPeriod"
      />

      <p
        v-else-if="!nowError"
        class="app-loading"
      >
        Loading…
      </p>
    </div>
  </div>
</template>
