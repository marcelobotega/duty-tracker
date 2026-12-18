<script setup lang="ts">
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuItemIcon,
  MenuTrigger,
  type MenuOpenChangeReason
} from '@ui-sdk/vue/menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/vue/tooltip'
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppIcon from '~/components/AppIcon.vue'
import { useSidebar } from '~/composables/useSidebar'
import { useUpdatesStore } from '~/composables/useUpdates'
import { SETTINGS_PANES } from '~/destinations'

/**
 * The sidebar footer's shortcut into Settings (#677): one ghost control at the foot of the sidebar
 * that opens `SETTINGS_PANES` upward. The part owns the menu pattern; the focus lifecycle is this
 * file's:
 * an item press navigates without returning to the trigger, `Escape` and an outside press do return.
 */
const route = useRoute()
const router = useRouter()
const sidebar = useSidebar()
const updates = useUpdatesStore()
const updateReady = computed(() => updates.ready)

const TRIGGER_ID = 'settings-menu-trigger'

const currentPane = computed(() => SETTINGS_PANES.find((pane) => pane.name === route.name) ?? null)

const open = ref(false)
/** Suppresses the hover wash while the popup rises, so no item flashes under a resting cursor. */
const entering = ref(false)
/** Skips the exit animation: the anchor is about to leave the screen and must not float alone. */
const instant = ref(false)

function focusTrigger(): void {
  document.getElementById(TRIGGER_ID)?.focus({ preventScroll: true })
}

// Opening on the current pane: a reader who came to Settings should not walk four rows to find it.
function focusCurrentPane(): void {
  const name = currentPane.value?.name

  if (name === undefined) {
    return
  }

  void nextTick(() => {
    document
      .querySelector<HTMLElement>(`[data-slot="menu-content"] [data-pane="${name}"]`)
      ?.focus({ preventScroll: true })
  })
}

function onOpenChange(value: boolean, details: { reason: MenuOpenChangeReason }): void {
  if (value) {
    entering.value = true
    focusCurrentPane()

    return
  }

  entering.value = false

  // An item press navigates instead: focus settles at the destination rather than bouncing here.
  if (details.reason === 'escape-key' || details.reason === 'outside-press') {
    focusTrigger()
  }
}

function onOpenChangeComplete(value: boolean): void {
  if (!value) {
    instant.value = false
  }
}

function onPointerMove(event: PointerEvent): void {
  if (entering.value && (event.movementX !== 0 || event.movementY !== 0)) {
    entering.value = false
  }
}

function choose(name: string): void {
  if (currentPane.value?.name === name) {
    return
  }

  void router.push({ name })
}

// The trigger leaves the screen when the sidebar hides or a peek starts closing, so an open menu
// closes at once rather than floating over an anchor that is no longer there.
const anchored = computed(() => sidebar.sidebarVisible.value && !sidebar.peekClosing.value)

watch(anchored, (shown) => {
  if (shown || !open.value) {
    return
  }

  instant.value = true
  open.value = false
})
</script>

<template>
  <div class="app-shell__footer-menu">
    <Menu
      v-model:open="open"
      :modal="false"
      @open-change="onOpenChange"
      @open-change-complete="onOpenChangeComplete"
    >
      <!-- One element, two behaviors: the menu's trigger is the tooltip's trigger, which `AppTooltip`
           cannot render because it owns its button. -->
      <Tooltip
        :delay="180"
        :disabled="open"
      >
        <TooltipTrigger>
          <template #render="{ props: tooltipProps }">
            <MenuTrigger
              :id="TRIGGER_ID"
              v-bind="tooltipProps"
              class="app-button app-button--ghost app-button--icon app-shell__footer-trigger"
              aria-label="Settings"
              data-test="settings-menu-trigger"
            >
              <AppIcon name="settings" />
              <span
                v-if="updateReady"
                class="app-notice-dot app-shell__footer-dot"
                data-test="update-dot"
                aria-hidden="true"
              />
            </MenuTrigger>
          </template>
        </TooltipTrigger>
        <TooltipContent
          class="app-tooltip"
          side="top"
          align="start"
          :side-offset="6"
        >
          Settings
        </TooltipContent>
      </Tooltip>

      <MenuContent
        :class="{ 'app-menu--instant': instant }"
        class="app-menu app-menu--corner"
        side="top"
        align="start"
        :side-offset="8"
        :collision-padding="8"
        final-focus="none"
        :data-entering="entering || undefined"
        @pointermove="onPointerMove"
      >
        <MenuItem
          v-for="pane in SETTINGS_PANES"
          :key="pane.name"
          :value="pane.name"
          :data-pane="pane.name"
          class="app-menu__item"
          :class="{ 'app-menu__item--current': currentPane?.name === pane.name }"
          :aria-current="currentPane?.name === pane.name ? 'true' : undefined"
          @select="choose(pane.name)"
        >
          <MenuItemIcon>
            <AppIcon :name="pane.icon" />
          </MenuItemIcon>
          {{ pane.label }}
          <span
            v-if="pane.updateReadyDot === true && updateReady"
            class="app-notice-dot app-menu__item-dot"
            data-test="update-dot"
            aria-hidden="true"
          />
        </MenuItem>
      </MenuContent>
    </Menu>
  </div>
</template>
