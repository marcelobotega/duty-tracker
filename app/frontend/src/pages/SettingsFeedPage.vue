<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useQuery } from '@pinia/colada'
import { fieldErrors as detailsOf } from '~/api'
import AppAlert from '~/components/AppAlert.vue'
import AppButton from '~/components/AppButton.vue'
import AppField from '~/components/AppField.vue'
import { useCalendarFeed } from '~/composables/useCalendarFeed'
import { useOnCallPeriods } from '~/composables/useOnCallPeriods'
import { useProfile } from '~/composables/useProfile'
import { calendarFeedLastRunQuery } from '~/queries/calendarFeed'
import { calendarFeedEventName, calendarFeedFailure } from '~/utils/calendarFeed'
import { formatDateTime } from '~/utils/dates'

/**
 * `/settings/feed` (#505, #609, #612): the profile's incident.io feed, previewed before anything is
 * written. It is a Settings pane, not a screen: it has no heading and no back button, because the
 * destination's title and its segment control are the navigation.
 *
 * The URL and the preview read the same field, so the pane owns the write too: leaving the field
 * saves the URL, which is what makes the preview run, and a blank one clears it. An invalid URL is
 * refused by the operation and its complaint lands under the input, as before. The preview operation fetches and parses
 * in the main process, and its two lists are the events the app would propose — the parser drops
 * all-day events and sub-daily recurrences before they get here.
 *
 * `Refresh` is the only one in the app: state vocabulary's one word for re-asking the feed. A failed
 * preview is the same action, worded `Try again`, so a reader is never offered two names for the
 * same read.
 *
 * An event becomes an incident on the current period, not on a period of its own: one feed event is
 * one disturbance to log, and the period it happened in already exists. The incident operation still
 * decides whether the window fits that period and whether it overlaps, and its refusal is the toast
 * the mutation raises; the pane only stops offering the action when there is no current period.
 */
const { profile, pending: profilePending, error: profileError, save } = useProfile()
const { data: lastRun } = useQuery(calendarFeedLastRunQuery)
const {
  currentPeriod,
  pending: periodsPending,
  error: periodsError
} = useOnCallPeriods({ findCurrent: true })

/**
 * The period an event can be logged on: the current one, in progress or the next handover.
 */
const incidentPeriod = computed(() => currentPeriod.value)

const hasFeedUrl = computed(() => (profile.value?.calendarFeedUrl ?? '').trim() !== '')

const {
  preview,
  pending: previewPending,
  error: previewError,
  logging,
  syncing,
  refresh,
  logIncident
} = useCalendarFeed({
  enabled: hasFeedUrl,
  onCallPeriodId: () => incidentPeriod.value?.id ?? null
})

const failure = computed(() =>
  previewError.value === null ? null : calendarFeedFailure(previewError.value)
)

const feedUrl = ref('')
const urlError = ref('')
const savingUrl = ref(false)

watch(
  profile,
  (value) => {
    feedUrl.value = value?.calendarFeedUrl ?? ''
  },
  { immediate: true }
)

/** The URL as stored, trimmed the way the write below sends it; `null` until the profile answered. */
const savedFeedUrl = computed(() => profile.value?.calendarFeedUrl?.trim() ?? null)

async function saveUrl(): Promise<void> {
  if (savingUrl.value) {
    return
  }

  // Leaving the field with the stored URL still in it is not an edit: no write, no toast.
  if (savedFeedUrl.value !== null && feedUrl.value.trim() === savedFeedUrl.value) {
    return
  }

  savingUrl.value = true
  urlError.value = ''

  try {
    // Only this field: the operation keeps every value the request omits, and a blank URL is the one
    // value that clears the stored one.
    await save({ calendarFeedUrl: feedUrl.value.trim() })
  } catch (error) {
    // A complaint that names the input belongs under it; everything else was toasted when the
    // mutation settled, and the input keeps what was typed.
    urlError.value = detailsOf(error).calendarFeedUrl ?? ''
  } finally {
    savingUrl.value = false
  }
}

/**
 * The one re-read, beside the field: a URL that changed since it was stored saves first (leaving
 * the field would have done it, but Refresh must never preview a URL that was never saved);
 * otherwise it simply re-asks the feed. A refused save surfaces under the input and does not
 * pretend to have refreshed.
 */
async function refreshFeed(): Promise<void> {
  if (savedFeedUrl.value !== null && feedUrl.value.trim() !== savedFeedUrl.value) {
    await saveUrl()

    if (urlError.value !== '') {
      return
    }
  }

  await refresh()
}

const upcoming = computed(() => preview.value?.upcoming ?? [])
const past = computed(() => preview.value?.past ?? [])
const previewEmpty = computed(
  () => preview.value !== undefined && upcoming.value.length === 0 && past.value.length === 0
)
const noCurrentPeriod = computed(
  () => !periodsPending.value && periodsError.value === null && incidentPeriod.value === null
)
</script>

<template>
  <div class="app-pane">
    <p class="app-group__hint">
      Preview what the incident.io calendar feed would propose before anything is written. Only
      events with a time of day are shown: all-day events and hourly, minutely or secondly
      recurrences are dropped by the parser.
    </p>
    <p
      class="app-group__hint"
      data-test="last-sync"
    >
      {{ lastRun?.ranAt ? `Last sync ${formatDateTime(lastRun.ranAt)} · ${lastRun.imported} imported · ${lastRun.updated} updated · ${lastRun.skipped} skipped` : 'No sync has run yet.' }}
    </p>

    <p
      v-if="profilePending && !profile"
      class="app-loading"
    >
      Loading…
    </p>

    <template v-else-if="profile">
      <AppAlert
        v-if="profileError !== null"
        tone="err"
        title="The profile could not be re-read"
        :description="profileError.message"
      />

      <form
        class="app-pane__section"
        @submit.prevent="saveUrl"
      >
        <h2 class="app-group__heading">
          Calendar feed URL
        </h2>

        <div class="app-settings-group">
          <div class="app-settings-row app-settings-row--stacked">
            <div class="app-settings-row__copy">
              <p class="app-settings-row__label">
                Incident.io calendar feed URL
              </p>
              <p class="app-settings-row__description">
                Only HTTPS URLs from app.incident.io are accepted, and an empty field clears the saved
                one. Leaving the field saves it and previews the events.
              </p>
            </div>

            <div class="app-settings-row__actions app-settings-row__actions--large">
              <div class="app-settings-row__control app-settings-row__control--grow">
                <AppField
                  label="Incident.io calendar feed URL"
                  name="calendar-feed-url"
                  :invalid="Boolean(urlError)"
                >
                  <input
                    id="calendar-feed-url"
                    v-model="feedUrl"
                    aria-label="Incident.io calendar feed URL"
                    data-test="feed-url"
                    type="url"
                    placeholder="https://app.incident.io/…"
                    :disabled="savingUrl"
                    @change="saveUrl"
                  >
                  <template
                    v-if="urlError"
                    #error
                  >
                    {{ urlError }}
                  </template>
                </AppField>
              </div>

              <AppButton
                type="button"
                icon="refresh"
                :loading="savingUrl || syncing || previewPending"
                :disabled="savingUrl || syncing || previewPending"
                data-test="refresh-feed"
                @click="refreshFeed"
              >
                Refresh
              </AppButton>
            </div>
          </div>
        </div>

        <!-- The re-read says where it is: under the field, with the previous preview still up and
             `Refresh` held, so a reader is never shown an empty screen for an answer on its way. -->
        <p
          v-if="previewPending"
          class="app-group__hint"
          data-test="feed-loading"
        >
          Fetching the feed…
        </p>
      </form>

      <p
        v-if="!hasFeedUrl"
        class="app-group__hint"
        data-test="no-feed-url"
      >
        Save a calendar feed URL to preview its events.
      </p>

      <section
        v-else
        class="app-pane__section"
      >
        <h2 class="app-group__heading">
          Events
        </h2>

        <AppAlert
          v-if="failure !== null"
          tone="err"
          :title="failure.title"
          :description="failure.description"
          data-test="feed-error"
        >
          <template #actions>
            <AppButton
              icon="refresh"
              data-test="retry-feed"
              @click="refreshFeed"
            >
              Try again
            </AppButton>
          </template>
        </AppAlert>

        <p
          v-else-if="previewEmpty"
          class="app-group__hint"
          data-test="feed-empty"
        >
          No upcoming events. No events in the past year.
        </p>

        <template v-else-if="preview">
          <AppAlert
            v-if="noCurrentPeriod"
            tone="attention"
            title="There is no current on-call period"
            description="Create one first, and an event can be logged as an incident on it."
            data-test="no-current-period"
          />

          <AppAlert
            v-else-if="periodsError !== null"
            tone="err"
            title="The current period could not be read"
            :description="periodsError.message"
            data-test="period-error"
          />

          <div class="app-pane__section">
            <div
              v-for="list in [
                { title: 'Upcoming', events: upcoming, test: 'upcoming', empty: 'No upcoming events.' },
                { title: 'Past year', events: past, test: 'past', empty: 'No events in the past year.' }
              ]"
              :key="list.test"
              data-test="event-list"
            >
              <h3 class="app-group__heading">
                {{ list.title }}
              </h3>

              <p
                v-if="list.events.length === 0"
                class="app-group__hint"
                :data-test="`no-${list.test}-events`"
              >
                {{ list.empty }}
              </p>

              <ul
                v-else
                class="app-feed__events"
              >
                <li
                  v-for="(event, index) in list.events"
                  :key="`${event.startDateTime}-${event.endDateTime}-${event.summary}-${index}`"
                  class="app-feed__event"
                  :data-test="`${list.test}-event`"
                >
                  <div class="app-feed__event-body">
                    <p class="app-feed__event-name">
                      {{ calendarFeedEventName(event) }}
                    </p>
                    <p class="app-group__hint">
                      {{ formatDateTime(event.startDateTime) }} →
                      {{ formatDateTime(event.endDateTime) }}
                    </p>
                  </div>
                  <AppButton
                    icon="create"
                    size="compact"
                    :loading="logging"
                    :disabled="logging || noCurrentPeriod"
                    data-test="add-event"
                    @click="logIncident(event)"
                  >
                    Add incident
                  </AppButton>
                </li>
              </ul>
            </div>
          </div>
        </template>
      </section>
    </template>

    <p
      v-else
      class="app-group__hint"
      data-test="no-profile"
    >
      No profile found, so the feed has no URL to read.
    </p>
  </div>
</template>
