<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import { useRouter } from 'vue-router'
import AppAlert from '~/components/AppAlert.vue'
import AppButton from '~/components/AppButton.vue'
import AppField from '~/components/AppField.vue'
import { useOnCallPeriods } from '~/composables/useOnCallPeriods'
import { useQuickOpen } from '~/composables/useQuickOpen'
import { SETTINGS_PANES } from '~/destinations'
import type { IconName } from '~/icons'
import { formatDateTime } from '~/utils/dates'

/**
 * The palette's body (#614), mounted only while the surface is open: the period pages are read when
 * the reader asks for them, so a window that never presses `⌘K` makes no extra read.
 *
 * The list is `useOnCallPeriods`', never a private page: the shell's data flow is
 * `queries/` → `composables/` → component, and a palette is not a reason to read around it. Its
 * sentinel walks the pages as the reader scrolls, so "over periods" is not the first page.
 */
interface QuickOpenEntry {
  readonly key: string
  readonly label: string
  readonly icon: IconName
  readonly to: RouteLocationRaw
}

/** The palette's Settings rows, built from the one list of panes (#676): `Settings: Profile`… */
const SETTINGS_ENTRIES: readonly QuickOpenEntry[] = SETTINGS_PANES.map((pane) => ({
  key: pane.name,
  label: `Settings: ${pane.label}`,
  icon: 'settings',
  to: { name: pane.name }
}))

const router = useRouter()
const { close } = useQuickOpen()

const query = ref('')
const search = ref<HTMLInputElement | null>(null)

const { periods, pending, error, hasMore, hasLoaded, sentinelRef } = useOnCallPeriods()

onMounted(() => {
  search.value?.focus()
})

const periodEntries = computed<QuickOpenEntry[]>(() =>
  periods.value.map((period) => ({
    key: `period-${period.id}`,
    label: `${formatDateTime(period.startDateTime)} – ${formatDateTime(period.endDateTime)}`,
    icon: 'periods',
    to: { name: 'period', params: { id: period.id } }
  }))
)

const entries = computed(() => {
  const needle = query.value.trim().toLowerCase()
  const matches = (entry: QuickOpenEntry): boolean =>
    needle === '' || entry.label.toLowerCase().includes(needle)

  return {
    settings: SETTINGS_ENTRIES.filter(matches),
    periods: periodEntries.value.filter(matches)
  }
})

/**
 * Every period page has been read and the search can answer for the whole list. An unread page may
 * still hold a match, so "nothing matches" is only true once this is.
 */
const periodSearchComplete = computed(
  () => !pending.value && error.value === null && !hasMore.value
)

const isEmpty = computed(
  () =>
    entries.value.settings.length === 0 &&
    entries.value.periods.length === 0 &&
    periodSearchComplete.value
)

function choose(entry: QuickOpenEntry): void {
  close()
  void router.push(entry.to)
}

/** `Enter` in the search field opens the first match, the way a palette is expected to answer. */
function chooseFirst(): void {
  const first = entries.value.settings[0] ?? entries.value.periods[0]

  if (first !== undefined) {
    choose(first)
  }
}

// A function ref is how the template hands the sentinel over without the compiler mistaking the
// setup binding for an unused variable; the composable's observer walks the pages from it.
function setSentinel(element: unknown): void {
  sentinelRef.value = element instanceof HTMLElement ? element : null
}
</script>

<template>
  <AppField
    label="Search"
    name="quick-open-search"
  >
    <input
      id="quick-open-search"
      ref="search"
      v-model="query"
      aria-label="Search periods and Settings panes"
      type="text"
      autocomplete="off"
      spellcheck="false"
      data-test="quick-open-search"
      @keydown.enter.prevent="chooseFirst"
    >
  </AppField>

  <div class="app-quick-open__groups">
    <!--
      Settings do not depend on the period read: they are listed whether its first page is still
      pending, has failed, or has not matched. `chooseFirst` therefore only ever picks something the
      reader can see.
    -->
    <section
      v-if="entries.settings.length > 0"
      class="app-quick-open__group"
    >
      <h2 class="app-quick-open__heading">
        Settings
      </h2>
      <AppButton
        v-for="entry in entries.settings"
        :key="entry.key"
        class="app-quick-open__item"
        variant="ghost"
        :icon="entry.icon"
        @click="choose(entry)"
      >
        {{ entry.label }}
      </AppButton>
    </section>

    <section
      v-if="entries.periods.length > 0"
      class="app-quick-open__group"
    >
      <h2 class="app-quick-open__heading">
        Periods
      </h2>
      <AppButton
        v-for="entry in entries.periods"
        :key="entry.key"
        class="app-quick-open__item"
        variant="ghost"
        :icon="entry.icon"
        @click="choose(entry)"
      >
        {{ entry.label }}
      </AppButton>
    </section>

    <output
      v-if="pending && !hasLoaded"
      class="app-quick-open__status"
    >
      Loading…
    </output>

    <AppAlert
      v-else-if="error !== null"
      tone="err"
      role="alert"
      title="The periods could not be read"
      description="Settings panes are still available."
    />

    <output
      v-else-if="isEmpty"
      class="app-quick-open__status"
    >
      Nothing matches “{{ query }}”.
    </output>

    <!-- Kept mounted while pages remain: the observer asks for the next page from it, and the
         empty state must not hide it before the search is complete. -->
    <div
      :ref="setSentinel"
      class="app-quick-open__sentinel"
    />
  </div>
</template>
