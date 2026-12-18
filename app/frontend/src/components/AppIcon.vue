<script setup lang="ts">
import { computed } from 'vue'
import { ICONS, type IconName, type IconSize } from '~/icons'

/**
 * The one icon in the app (#600). It draws a concept from the vocabulary, so an icon passed around
 * as a string no longer compiles, and ESLint keeps every other module out of `@lucide/vue`.
 *
 * `currentColor` and the 2 px stroke are pinned here rather than inherited, so a drawing change is
 * this wrapper's decision and not a library default's.
 *
 * Without a label the glyph is decoration and stays out of the accessibility tree; an icon-only
 * control names the act through `label`, and the wrapper renders the `img` role with it.
 */
const props = withDefaults(defineProps<{ name: IconName; size?: IconSize; label?: string }>(), {
  size: 16,
  label: ''
})

// An empty label is no label: `label=""` or a whitespace-only value from a bound field must not
// leave an unnamed node in the accessibility tree, which is worse than a hidden glyph.
const decorative = computed(() => props.label.trim() === '')
</script>

<template>
  <component
    :is="ICONS[name]"
    :size="size"
    color="currentColor"
    :stroke-width="2"
    :role="decorative ? undefined : 'img'"
    :aria-label="decorative ? undefined : label"
    :aria-hidden="decorative ? 'true' : undefined"
  />
</template>
