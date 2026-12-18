<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterView, useRoute, useRouter } from 'vue-router'
import AppIcon from '~/components/AppIcon.vue'
import AppLogo from '~/components/AppLogo.vue'
import AppTooltip from '~/components/AppTooltip.vue'
import PeriodSheet from '~/components/PeriodSheet.vue'
import QuickOpenSheet from '~/components/QuickOpenSheet.vue'
import SettingsSourceList from '~/components/SettingsSourceList.vue'
import SetupGate from '~/components/SetupGate.vue'
import ShellFooterMenu from '~/components/ShellFooterMenu.vue'
import SourceList from '~/components/SourceList.vue'
import ToastRegion from '~/components/ToastRegion.vue'
import UpdateNotice from '~/components/UpdateNotice.vue'
import { useAppCommands } from '~/composables/useAppCommands'
import { useSetup } from '~/composables/useSetup'
import { useSidebar, SIDEBAR_WIDTH } from '~/composables/useSidebar'
import { useUpdateReady } from '~/composables/useUpdateReady'
import { isSettingsRoute } from '~/destinations'

// The tray and the application menu reach the window as commands (#506); this is where the shell
// subscribes, once, for as long as it is mounted.
useAppCommands(useRouter())

// Above the gate on purpose: the update subscription must exist while the first-run wizard is up, or
// a build staged before the shell mounted would never be announced (#507). Only the notice itself is
// drawn in the shell.
const { version, restarting, restart, dismiss } = useUpdateReady()

const route = useRoute()
const sidebar = useSidebar()
const { status } = useSetup()

const rail = ref(false)
const railQuery = window.matchMedia('(max-width: 1079px)')

function syncRail(): void {
  rail.value = railQuery.matches
}

const shellReady = computed(() => status.value?.completed === true)
const reportedOpen = computed(() =>
  !shellReady.value || sidebar.fullscreen.value ? null : sidebar.visible.value
)

watch(
  reportedOpen,
  (open) => {
    void sidebar.reportSidebarState(open)
  },
  { immediate: true }
)

const settings = computed(() => isSettingsRoute(route.name))

// The one thing Back to app needs from the shell (#676): the last destination that was not
// Settings. A deep link or a reload has none, and the nav falls back to Current.
const returnTo = ref<string | null>(null)

watch(
  route,
  (to) => {
    sidebar.clearPeek()

    if (!isSettingsRoute(to.name)) {
      returnTo.value = to.fullPath
    }
  },
  { immediate: true }
)

const sidebarTrack = computed(() => {
  if (!sidebar.visible.value) {
    return '0px'
  }

  return rail.value ? '64px' : `${sidebar.preferredWidth.value}px`
})

const shellStyle = computed(() => ({
  '--sidebar-track': sidebarTrack.value,
  '--sidebar-width': rail.value ? '64px' : `${sidebar.preferredWidth.value}px`
}))

const toggleLabel = computed(() =>
  sidebar.dockedVisible.value ? 'Hide sidebar' : 'Show sidebar'
)

function onToggleClick(event: MouseEvent): void {
  sidebar.toggleSidebar(event.detail > 0)
}

function onToggleKeyDown(event: KeyboardEvent): void {
  if (event.key === 'ArrowDown' && !sidebar.visible.value) {
    event.preventDefault()
    sidebar.keyboardPeek()
  }
}

function onShellPointerMove(event: PointerEvent): void {
  if (sidebar.peekMode.value === 'button') {
    sidebar.trackButtonPath(event)

    return
  }

  sidebar.trackEdge(event)
}

function onPeekKeyDown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || event.defaultPrevented || sidebar.peekMode.value === null) {
    return
  }

  event.preventDefault()
  event.stopPropagation()
  sidebar.dismissPeek(true)
}

function onPeekPointerDown(event: PointerEvent): void {
  if (sidebar.peekMode.value === null) {
    sidebar.cancelPendingReveal()

    return
  }

  const target = event.target as HTMLElement

  if (
    target.closest('#app-sidebar, #sidebar-toggle-button, dialog, [role="dialog"], [role="menu"]') ===
    null
  ) {
    sidebar.dismissPeek()
  }
}

function onPeekFocusIn(event: FocusEvent): void {
  if (sidebar.peekMode.value === null) {
    return
  }

  const target = event.target as HTMLElement

  if (
    target.closest('#app-sidebar, #sidebar-toggle-button, dialog, [role="dialog"], [role="menu"]') ===
    null
  ) {
    sidebar.dismissPeek()
  }
}

onMounted(() => {
  syncRail()
  railQuery.addEventListener('change', syncRail)
  document.addEventListener('keydown', onPeekKeyDown, true)
  document.addEventListener('pointerdown', onPeekPointerDown)
  document.addEventListener('focusin', onPeekFocusIn)
  document.addEventListener('wheel', sidebar.cancelPendingReveal)
})

onBeforeUnmount(() => {
  railQuery.removeEventListener('change', syncRail)
  document.removeEventListener('keydown', onPeekKeyDown, true)
  document.removeEventListener('pointerdown', onPeekPointerDown)
  document.removeEventListener('focusin', onPeekFocusIn)
  document.removeEventListener('wheel', sidebar.cancelPendingReveal)
})
</script>

<template>
  <!-- The shell never mounts under the wizard (#504): the first run takes the whole window. -->
  <SetupGate>
    <!-- The window's frame (#608): an empty native title-bar band over a source list and one
         workspace. Every control here is the renderer's; the traffic lights are AppKit's. -->
    <div
      class="app-shell"
      :class="{
        'app-shell--sidebar-hidden': !sidebar.visible.value,
        'app-shell--fullscreen': sidebar.fullscreen.value,
        'app-shell--resizing': sidebar.resizing.value
      }"
      :data-sidebar-motion="sidebar.motion.value || undefined"
      :style="shellStyle"
      @pointermove="onShellPointerMove"
      @pointerleave="sidebar.leavePeek()"
    >
      <!-- One height, two places: this row is `--titlebar-height`, the same constant main passes to
           `InvisibleTitleBarHeight`, and the only drag region in the window. The band is empty: a
           drag region swallows clicks and WKWebView has no drag opt-out, so the sidebar toggle
           sits below it (#766). -->
      <div
        class="app-shell__band"
        data-test="titlebar-band"
        aria-hidden="true"
      >
        <div class="app-shell__band-drag" />
      </div>

      <AppTooltip
        v-if="!sidebar.fullscreen.value"
        id="sidebar-toggle-button"
        class="app-button app-button--ghost app-button--icon app-sidebar-toggle"
        :data-test="sidebar.dockedVisible.value ? 'sidebar-collapse' : 'sidebar-expand'"
        :aria-expanded="sidebar.sidebarVisible.value"
        aria-controls="app-sidebar"
        :aria-label="toggleLabel"
        aria-keyshortcuts="Control+Meta+S"
        :label="`${toggleLabel} (⌃⌘S)`"
        :delay="1000"
        :disabled="sidebar.peekMode.value !== null"
        @click="onToggleClick"
        @pointerenter="sidebar.visible.value ? undefined : sidebar.schedulePeek(180, 'button')"
        @pointerleave="sidebar.cancelPeekTimer()"
        @keydown="onToggleKeyDown"
      >
        <AppIcon name="sidebarToggle" />
      </AppTooltip>

      <aside
        id="app-sidebar"
        class="app-shell__sidebar"
        :class="{
          'app-shell__sidebar--peek': sidebar.peekOpen.value,
          'app-shell__sidebar--peek-closing': sidebar.peekOpen.value && sidebar.peekClosing.value
        }"
        aria-label="Main navigation"
        :inert="!sidebar.sidebarVisible.value"
        :aria-hidden="!sidebar.sidebarVisible.value || undefined"
        @pointerenter="sidebar.cancelPeekTimer()"
        @pointerleave="sidebar.leavePeek()"
      >
        <div
          class="app-shell__sidebar-inner"
          :class="{ 'app-shell__sidebar-inner--settings': settings }"
        >
          <SettingsSourceList
            v-if="settings"
            :return-to="returnTo"
          />

          <template v-else>
            <div class="app-shell__lockup">
              <AppLogo />
            </div>

            <SourceList />
          </template>

          <!-- The footer's one chrome control (#677): the shortcut into Settings, in both sidebar
               modes and the 64 px rail. -->
          <ShellFooterMenu />
        </div>
        <div
          v-if="sidebar.visible.value"
          class="app-sidebar-resize"
          role="slider"
          tabindex="0"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          aria-controls="app-sidebar"
          :aria-valuemin="SIDEBAR_WIDTH.min"
          :aria-valuemax="SIDEBAR_WIDTH.max"
          :aria-valuenow="Math.min(sidebar.preferredWidth.value, sidebar.maxWidth.value)"
          @pointerdown="sidebar.onSeparatorPointerDown"
          @keydown="sidebar.onSeparatorKeyDown"
        />
      </aside>

      <main class="app-shell__workspace">
        <RouterView />
      </main>

      <!-- The staged update (#608), floated at the window's top right: the source-list column
           is too narrow for its glyph, version and two actions together. -->
      <UpdateNotice
        :version="version"
        :restarting="restarting"
        @restart="restart"
        @dismiss="dismiss"
      />
    </div>
  </SetupGate>

  <!-- The period sheet (#609), mounted once: the workspace's `?edit` flag and `New period` both
       open the same surface, so it cannot belong to either route. -->
  <PeriodSheet />

  <!-- Quick Open (#614): the `⌘K` command opens this and nothing else owns it. -->
  <QuickOpenSheet />

  <!-- The window's one toast surface (#605), mounted once so a failure outlives the sheet or the
       route that produced it — and the wizard, which shares the window. -->
  <ToastRegion />
</template>
