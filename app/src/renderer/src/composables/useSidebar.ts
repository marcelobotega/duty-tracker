import { computed, ref } from 'vue'
import { api, call } from '~/api'

export const SIDEBAR_WIDTH = { min: 180, max: 320, initial: 220, step: 16 } as const

const WIDTH_KEY = 'duty-tracker.sidebarWidth'
const PANEL_ID = 'app-sidebar'
const TOGGLE_ID = 'sidebar-toggle-button'

type PeekMode = 'edge' | 'button' | 'keyboard'

export function clampSidebarWidth(width: number): number {
  return Math.round(Math.min(SIDEBAR_WIDTH.max, Math.max(SIDEBAR_WIDTH.min, width)))
}

export function sidebarWidthForKey(
  width: number,
  key: string,
  rtl: boolean
): number | undefined {
  const wider = rtl ? 'ArrowLeft' : 'ArrowRight'
  const narrower = rtl ? 'ArrowRight' : 'ArrowLeft'

  // A vertical slider answers Up=wider/Down=narrower in both directions; Left/Right follow RTL.
  if (key === wider || key === 'ArrowUp') return clampSidebarWidth(width + SIDEBAR_WIDTH.step)
  if (key === narrower || key === 'ArrowDown')
    return clampSidebarWidth(width - SIDEBAR_WIDTH.step)
  if (key === 'Home') return SIDEBAR_WIDTH.min
  if (key === 'End') return SIDEBAR_WIDTH.max

  return undefined
}

function readPreferredWidth(): number {
  try {
    const saved = Number(window.localStorage.getItem(WIDTH_KEY))

    return Number.isFinite(saved) && saved > 0
      ? clampSidebarWidth(saved)
      : SIDEBAR_WIDTH.initial
  } catch {
    return SIDEBAR_WIDTH.initial
  }
}

function savePreferredWidth(width: number): void {
  try {
    window.localStorage.setItem(WIDTH_KEY, String(width))
  } catch {
    return
  }
}

function availableMax(): number {
  return Math.max(SIDEBAR_WIDTH.min, Math.min(SIDEBAR_WIDTH.max, window.innerWidth - 480))
}

function childPopupOpen(): boolean {
  if (document.querySelector('[aria-modal="true"], [role="menu"]:not([inert])') !== null) {
    return true
  }

  try {
    return document.querySelector('dialog:modal') !== null
  } catch {
    return false
  }
}

const visible = ref(true)
const fullscreen = ref(false)
const motion = ref(false)
const resizing = ref(false)
const preferredWidth = ref(readPreferredWidth())
const peekMode = ref<PeekMode | null>(null)
const peekClosing = ref(false)
const peekPointerMotion = ref(false)

let peekTimer: ReturnType<typeof setTimeout> | undefined
let lastReported: boolean | null | undefined
let motionTimer: ReturnType<typeof setTimeout> | undefined
let previousFocus: HTMLElement | null = null

function cancelPeekTimer(): void {
  if (peekTimer !== undefined) {
    clearTimeout(peekTimer)
    peekTimer = undefined
  }
}

function clearPeek(): void {
  cancelPeekTimer()
  peekMode.value = null
  peekClosing.value = false
}

function dismissPeek(restoreFocus = false): void {
  const panel = document.getElementById(PANEL_ID)
  const toggle = document.getElementById(TOGGLE_ID)
  const focusInside = panel?.contains(document.activeElement) ?? false

  cancelPeekTimer()

  if (peekMode.value === null) {
    return
  }

  if (restoreFocus || focusInside) {
    const target =
      previousFocus !== null && previousFocus.isConnected && previousFocus !== document.body
        ? previousFocus
        : toggle
    target?.focus({ preventScroll: true })
  }

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  if (peekPointerMotion.value && !reducedMotion) {
    peekClosing.value = true
    peekTimer = setTimeout(() => {
      peekMode.value = null
      peekClosing.value = false
      peekTimer = undefined
    }, 200)
  } else {
    peekMode.value = null
    peekClosing.value = false
  }
}

function revealPeek(mode: PeekMode): void {
  if (peekMode.value === null) {
    previousFocus = document.activeElement as HTMLElement | null
  }

  cancelPeekTimer()
  peekPointerMotion.value = mode !== 'keyboard'
  peekClosing.value = false
  peekMode.value = mode

  if (mode === 'keyboard') {
    queueMicrotask(() => {
      document
        .getElementById(PANEL_ID)
        ?.querySelector<HTMLElement>('button, a[href]')
        ?.focus({ preventScroll: true })
    })
  }
}

function schedulePeek(delay: number, mode: PeekMode): void {
  if (peekTimer !== undefined) {
    return
  }

  peekTimer = setTimeout(() => {
    peekTimer = undefined

    if (!childPopupOpen() && !visible.value) {
      revealPeek(mode)
    }
  }, delay)
}

function closePeekAfter(delay: number): void {
  if (peekTimer !== undefined) {
    return
  }

  peekTimer = setTimeout(() => {
    peekTimer = undefined

    if (childPopupOpen()) {
      peekMode.value = null
      peekClosing.value = false
    } else {
      dismissPeek()
    }
  }, delay)
}

async function reportSidebarState(open: boolean | null): Promise<void> {
  if (open === lastReported) {
    return
  }

  lastReported = open

  try {
    await call(() => api().sidebar.set({ open }))
  } catch {
    return
  }
}

export function useSidebar() {
  const sidebarVisible = computed(() => visible.value || peekMode.value !== null)
  const peekOpen = computed(() => peekMode.value !== null && !visible.value)
  const dockedVisible = computed(() => visible.value)
  const maxWidth = computed(() => availableMax())

  function toggleSidebar(animate = false): void {
    const panel = document.getElementById(PANEL_ID)
    const hideFocus = panel?.contains(document.activeElement) ?? false

    clearPeek()
    motion.value = animate
    visible.value = !visible.value

    if (hideFocus && !visible.value) {
      document.getElementById(TOGGLE_ID)?.focus({ preventScroll: true })
    }

    if (motionTimer !== undefined) {
      clearTimeout(motionTimer)
    }

    if (animate) {
      motionTimer = setTimeout(() => {
        motion.value = false
        motionTimer = undefined
      }, 200)
    }
  }

  function setFullscreen(value: boolean): void {
    fullscreen.value = value
  }

  function cancelPendingReveal(): void {
    if (peekMode.value === null) {
      cancelPeekTimer()
    }
  }

  function setPreferredWidth(width: number): void {
    preferredWidth.value = Math.min(clampSidebarWidth(width), availableMax())
  }

  function commitWidth(width: number): void {
    setPreferredWidth(width)
    savePreferredWidth(preferredWidth.value)
  }

  function reset(): void {
    clearPeek()

    if (motionTimer !== undefined) {
      clearTimeout(motionTimer)
      motionTimer = undefined
    }

    visible.value = true
    fullscreen.value = false
    motion.value = false
    resizing.value = false
    preferredWidth.value = readPreferredWidth()
    previousFocus = null
    lastReported = undefined
  }

  function trackEdge(event: PointerEvent): void {
    if (visible.value || peekMode.value !== null) {
      return
    }

    const atEdge =
      document.documentElement.dir === 'rtl'
        ? event.clientX >= window.innerWidth - 16
        : event.clientX < 16

    if (!atEdge || event.clientY < 52) {
      cancelPeekTimer()

      return
    }

    const target = event.target as Element | null

    if (
      event.buttons > 0 ||
      target?.closest(
        'button, a[href], input, select, textarea, [contenteditable="true"], [role="button"], [role="scrollbar"]'
      )
    ) {
      cancelPeekTimer()

      return
    }

    schedulePeek(100, 'edge')
  }

  function trackButtonPath(event: PointerEvent): void {
    const panel = document.getElementById(PANEL_ID)
    const toggle = document.getElementById(TOGGLE_ID)

    if (panel === null) {
      return
    }

    let left = panel.offsetLeft
    let right = left + panel.offsetWidth

    if (event.clientY < 52 && toggle !== null) {
      const box = toggle.getBoundingClientRect()
      left = Math.min(left, box.left)
      right = Math.max(right, box.right)
    }

    if (event.clientX >= left && event.clientX < right) {
      cancelPeekTimer()
    } else {
      closePeekAfter(event.clientY < 52 ? 360 : 80)
    }
  }

  function onSeparatorKeyDown(event: KeyboardEvent): void {
    if (resizing.value || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return
    }

    const rtl = document.documentElement.dir === 'rtl'
    const next = sidebarWidthForKey(preferredWidth.value, event.key, rtl)

    if (next === undefined) {
      return
    }

    event.preventDefault()
    commitWidth(next)
  }

  function onSeparatorPointerDown(event: PointerEvent): void {
    if (!event.isPrimary || event.button !== 0 || resizing.value) {
      return
    }

    const edge = event.currentTarget as HTMLElement
    const { pointerId, clientX } = event
    const direction = document.documentElement.dir === 'rtl' ? -1 : 1
    const startWidth = preferredWidth.value

    event.preventDefault()
    edge.focus({ preventScroll: true })
    edge.setPointerCapture(pointerId)
    resizing.value = true

    const finish = (): void => {
      edge.removeEventListener('pointermove', move)
      edge.removeEventListener('pointerup', finish)
      edge.removeEventListener('lostpointercapture', finish)
      window.removeEventListener('blur', finish)

      if (edge.hasPointerCapture(pointerId)) {
        edge.releasePointerCapture(pointerId)
      }

      resizing.value = false
      savePreferredWidth(preferredWidth.value)
    }

    const move = (pointer: PointerEvent): void => {
      if (pointer.pointerId !== pointerId) {
        return
      }

      preferredWidth.value = Math.min(
        availableMax(),
        clampSidebarWidth(startWidth + (pointer.clientX - clientX) * direction)
      )
    }

    edge.addEventListener('pointermove', move)
    edge.addEventListener('pointerup', finish)
    edge.addEventListener('lostpointercapture', finish)
    window.addEventListener('blur', finish)
  }

  return {
    visible,
    fullscreen,
    motion,
    resizing,
    preferredWidth,
    peekMode,
    peekClosing,
    sidebarVisible,
    peekOpen,
    maxWidth,
    toggleSidebar,
    setFullscreen,
    reportSidebarState,
    cancelPendingReveal,
    dockedVisible,
    commitWidth,
    reset,
    revealPeek,
    dismissPeek,
    clearPeek,
    cancelPeekTimer,
    schedulePeek,
    closePeekAfter,
    trackEdge,
    trackButtonPath,
    leavePeek: () => {
      if (peekMode.value === 'button') {
        return
      }

      cancelPeekTimer()

      if (peekMode.value === 'edge') {
        closePeekAfter(80)
      }
    },
    keyboardPeek: () => {
      cancelPeekTimer()
      revealPeek('keyboard')
    },
    onSeparatorKeyDown,
    onSeparatorPointerDown
  }
}
