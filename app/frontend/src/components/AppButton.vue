<script setup lang="ts">
import { Button } from '@ui-sdk/vue/button'
import { computed, useAttrs, useSlots } from 'vue'
import { RouterLink, type RouteLocationRaw } from 'vue-router'
import AppIcon from '~/components/AppIcon.vue'
import type { IconName } from '~/icons'

/**
 * The app's one action control (#601), built on the `button` part. Props say what the action is
 * for, not how it looks: the four intents and two heights are the contract's vocabulary, and the
 * classes in `assets/css/app.css` are the only place their look is written.
 *
 * `disabled` is the native state, so the control leaves the tab order and a form cannot submit
 * through it. `loading` is busy: the label stays, `aria-busy` is set, and a press does nothing.
 * There is no spinner anywhere in this app (#582).
 *
 * A `to` renders a router link: the part's link advice keeps the anchor's own semantics, and the
 * button's press runs before `navigate`, so a disabled or loading link does not navigate. The
 * anchor carries the classes itself, not only through the part's props, so `a.app-button` — the
 * rule that keeps a link button from reading as a link — always matches.
 */
const props = withDefaults(
  defineProps<{
    variant?: 'primary' | 'secondary' | 'ghost' | 'destructive'
    size?: 'default' | 'compact'
    disabled?: boolean
    loading?: boolean
    to?: RouteLocationRaw
    icon?: IconName
    type?: 'button' | 'submit' | 'reset'
  }>(),
  {
    variant: 'secondary',
    size: 'default',
    disabled: false,
    loading: false,
    to: undefined,
    icon: undefined,
    type: 'button'
  }
)

const emit = defineEmits<{ click: [event: MouseEvent] }>()
const slots = useSlots()
const attrs = useAttrs()

// A button that shows only a glyph still needs a name. The wrapper infers the square shape from
// that pair rather than taking a `square` prop the old screens carried.
const accessibleName = computed(() => {
  const label = attrs['aria-label']

  return typeof label === 'string' ? label.trim() : ''
})
const iconOnly = computed(() => Boolean(props.icon) && !slots.default && accessibleName.value !== '')

const classes = computed(() => [
  'app-button',
  `app-button--${props.variant}`,
  props.size === 'compact' ? 'app-button--compact' : '',
  iconOnly.value ? 'app-button--icon' : ''
])

const busy = computed(() => (props.loading ? 'true' : undefined))

function onClick(event: MouseEvent) {
  if (props.loading) {
    event.preventDefault()

    return
  }

  emit('click', event)
}
</script>

<template>
  <Button
    v-if="!to"
    :class="classes"
    :disabled="disabled"
    :type="type"
    :aria-busy="busy"
    @click="onClick"
  >
    <AppIcon
      v-if="icon"
      :name="icon"
    />
    <span
      v-if="$slots.default"
      class="app-button__label"
    ><slot /></span>
  </Button>
  <Button
    v-else
    :class="classes"
    :disabled="disabled"
    :aria-busy="busy"
    @click="onClick"
  >
    <template #render="{ props: part }">
      <RouterLink
        v-slot="{ href, navigate }"
        :to="to"
        custom
      >
        <a
          v-bind="part"
          :class="classes"
          :href="href"
          @click="navigate"
        >
          <AppIcon
            v-if="icon"
            :name="icon"
          />
          <span
            v-if="$slots.default"
            class="app-button__label"
          ><slot /></span>
        </a>
      </RouterLink>
    </template>
  </Button>
</template>
