<script setup lang="ts">
/**
 * A strip or panel carrying one message (#601). It is built, not wrapped: the contract has no icon
 * convention, so the tone is a left edge and the title and body are plain text. The caller keeps the
 * words and the actions; the wrapper keeps the shape.
 */
import type { Tone } from '~/types/tone'

defineProps<{
  tone: Tone
  title: string
  description?: string
}>()
</script>

<template>
  <section
    class="app-alert"
    :data-tone="tone"
  >
    <p class="app-alert__title">
      {{ title }}
    </p>
    <p
      v-if="description"
      class="app-alert__description"
    >
      {{ description }}
    </p>
    <div
      v-if="$slots.actions"
      class="app-alert__actions"
    >
      <slot name="actions" />
    </div>
  </section>
</template>
