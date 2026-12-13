<script setup lang="ts">
import { RouterLink, useRoute } from 'vue-router'
import AppIcon from '~/components/AppIcon.vue'
import { DESTINATIONS } from '~/destinations'

/**
 * The shell's navigation (#608): three stateless destinations, and nothing else.
 *
 * A row is a glyph, a name and a path. The current destination is `--ink` at weight 500 — weight, not
 * a wash (`docs/design/density.md`) — and every row is the same height on every screen, so an update
 * arriving never moves the list.
 */
const route = useRoute()

// `/` is the Current destination only; every other path is under one of the two named prefixes.
function isCurrent(to: string): boolean {
  return to === '/' ? route.path === '/' : route.path === to || route.path.startsWith(`${to}/`)
}
</script>

<template>
  <nav
    class="app-source-list"
    aria-label="Destinations"
  >
    <RouterLink
      v-for="destination in DESTINATIONS"
      :key="destination.to"
      :to="destination.to"
      class="app-source-list__link"
      :title="destination.label"
      :aria-current="isCurrent(destination.to) ? 'page' : undefined"
    >
      <AppIcon
        :name="destination.icon"
        class="app-source-list__icon"
      />
      <span class="app-source-list__label">{{ destination.label }}</span>
    </RouterLink>
  </nav>
</template>
