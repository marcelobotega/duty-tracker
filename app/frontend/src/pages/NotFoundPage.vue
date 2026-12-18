<script setup lang="ts">
import AppButton from '~/components/AppButton.vue'
import AppIcon from '~/components/AppIcon.vue'

/**
 * An address that is not a route (`docs/design/states.md` § Empty, tier 1): a stale link, a shortcut
 * from an older build, or a route the map deleted. It is a pane inside the shell, so the source list
 * survives it and the reader can still reach a destination — the words and the one action are the
 * state table's, and there is no second "Dashboard" the contract does not have.
 */
</script>

<template>
  <div class="app-page">
    <div class="app-empty">
      <AppIcon
        name="notFound"
        :size="32"
      />
      <h1 class="app-empty__title">
        There is no page at that address
      </h1>
      <p class="app-empty__description">
        It may have moved, or the shortcut may be out of date.
      </p>
      <div class="app-empty__actions">
        <AppButton
          to="/"
          icon="currentPeriod"
        >
          Go to Current
        </AppButton>
      </div>
    </div>
  </div>
</template>
