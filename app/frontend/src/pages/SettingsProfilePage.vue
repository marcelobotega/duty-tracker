<script setup lang="ts">
import type { ThemePreference } from '~/contract/theme'
import AppAlert from '~/components/AppAlert.vue'
import AppSegmentedControl from '~/components/AppSegmentedControl.vue'
import ProfileForm from '~/components/ProfileForm.vue'
import { useAppearance } from '~/composables/useAppearance'
import { useProfile } from '~/composables/useProfile'

/**
 * `/settings/profile` (#503, #612): the personal pane — the appearance preference above the one
 * profile, edited as a whole.
 *
 * `Appearance` is here rather than in a fifth pane because one preference does not earn a
 * destination. Its control writes `system`, `light` or `dark` through the IPC spine; the pane never
 * resolves `system` into a scheme, because main already gave the window frame that answer.
 *
 * The profile half is the read and its three states — reading, refused, absent — and the form is
 * mounted only once the profile has answered, so its values are the stored row rather than a form
 * that fills itself in behind a person who has started typing. A save reconciles the cached profile
 * and marks every calculation stale (`queries/profile.ts`); the confirmation is the mutation's
 * toast.
 */
const { preference, saving: savingTheme, error: themeError, choose } = useAppearance()
const { profile, pending, error, save } = useProfile()

const THEMES: readonly { value: ThemePreference, label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' }
]

function chooseTheme(value: string): void {
  // The control names a string; only the three preference values reach the operation.
  const match = THEMES.find((theme) => theme.value === value)
  if (match !== undefined) {
    void choose(match.value)
  }
}
</script>

<template>
  <div class="app-pane">
    <section class="app-pane__section">
      <h2 class="app-group__heading">
        Appearance
      </h2>

      <div class="app-settings-group">
        <div class="app-settings-row">
          <div class="app-settings-row__copy">
            <p class="app-settings-row__label">
              Appearance
            </p>
            <p class="app-settings-row__description">
              The window follows your Mac on System, or keeps the one you pick here.
            </p>
          </div>

          <div class="app-settings-row__control app-settings-row__control--wide">
            <AppSegmentedControl
              :items="THEMES"
              :value="preference"
              label="Appearance"
              :aria-busy="savingTheme"
              data-test="appearance"
              @change="chooseTheme"
            />
          </div>
        </div>
      </div>

      <AppAlert
        v-if="themeError !== null"
        tone="err"
        title="The appearance could not be read"
        :description="themeError.message"
      />
    </section>

    <p
      v-if="pending && profile === undefined"
      class="app-loading"
    >
      Loading…
    </p>

    <AppAlert
      v-else-if="error !== null"
      tone="err"
      title="The profile could not be read"
      :description="error.message"
    />

    <ProfileForm
      v-if="profile"
      :profile="profile"
      :save="save"
    />

    <p
      v-else-if="error === null && !pending"
      class="app-group__hint"
      data-test="no-profile"
    >
      No profile found.
    </p>
  </div>
</template>
