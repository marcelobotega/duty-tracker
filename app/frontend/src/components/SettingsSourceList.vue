<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import AppIcon from '~/components/AppIcon.vue'
import { useUpdatesStore } from '~/composables/useUpdates'
import { SETTINGS_PANES } from '~/destinations'

/**
 * Settings' navigation (#676), drawn in the shell's sidebar in place of the source list while a pane
 * is open: Back to app, the nav's name, and the five panes.
 *
 * A pane is a link, not a mode: a deep link, a reload and open-in-new-window all keep working, and
 * the current one is `--ink` at weight 500 like a current destination — the source list's row, so
 * both sidebars are the same height rhythm.
 */
const props = defineProps<{ returnTo: string | null }>()

const route = useRoute()
const router = useRouter()
const updates = useUpdatesStore()
const updateReady = computed(() => updates.ready)

/** Where a history back would land, in the same spelling `returnTo` keeps. None on a fresh mount. */
function previousAddress(): string | null {
  const back = router.options.history.state.back

  return typeof back === 'string' ? back.replace(/^#/, '') : null
}

/**
 * Back returns to the destination the window was on before Settings took the sidebar. The entry
 * behind is that destination unless the person moved between panes first, so a matching history
 * entry is walked back to and anything else pushes it; a deep link has no destination at all.
 */
function backToApp(): void {
  if (props.returnTo === null) {
    void router.push('/')

    return
  }

  if (previousAddress() === props.returnTo) {
    router.back()

    return
  }

  void router.push(props.returnTo)
}
</script>

<template>
  <nav
    class="app-settings-nav"
    aria-label="Settings"
  >
    <button
      type="button"
      class="app-source-list__link app-settings-nav__back"
      title="Back to app"
      aria-label="Back to app"
      data-test="settings-back"
      @click="backToApp"
    >
      <AppIcon
        name="back"
        class="app-source-list__icon"
      />
      <span class="app-source-list__label">Back to app</span>
    </button>

    <h2 class="app-settings-nav__heading">
      Settings
    </h2>

    <RouterLink
      v-for="pane in SETTINGS_PANES"
      :key="pane.name"
      :to="{ name: pane.name }"
      class="app-source-list__link"
      :title="pane.label"
      :aria-current="route.name === pane.name ? 'page' : undefined"
    >
      <AppIcon
        :name="pane.icon"
        class="app-source-list__icon"
      />
      <span class="app-source-list__label">{{ pane.label }}</span>
      <span
        v-if="pane.updateReadyDot === true && updateReady"
        class="app-notice-dot app-source-list__dot"
        data-test="update-dot"
        aria-hidden="true"
      />
    </RouterLink>
  </nav>
</template>
