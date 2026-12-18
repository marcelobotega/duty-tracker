/**
 * The renderer suite's happy-dom gap: the Popover API.
 *
 * `@ui-sdk/core`'s capability check (`supportsTopLayer`) reads
 * `HTMLElement.prototype.showPopover`, so without these stubs every popup part in a test takes the
 * library's fallback path instead of the top-layer path a real Chromium takes. They are `??=`
 * rather than plain assignments because they are a stand-in, not an override: a happy-dom release
 * that implements the API takes over by itself.
 *
 * This file is a test artefact, like `support/mock-bridge.ts`, and the build never imports it. The
 * four entries are the set this environment needs, matching ui-sdk's documented test stubs.
 * Nothing here emulates the native behaviour — the top layer, the focus trap, the inert background,
 * Escape, the backdrop and focus return — which are asserted in `test/browser/` against a real
 * Chromium instead.
 */
HTMLElement.prototype.showPopover ??= function showPopover(): void {}
HTMLElement.prototype.hidePopover ??= function hidePopover(): void {}
Element.prototype.getAnimations ??= function getAnimations(): Animation[] {
  return []
}

document.head.append(
  Object.assign(document.createElement('style'), {
    // happy-dom 21 has no `[popover]` rule of its own, so a popup that is not in the top layer
    // would render with the wrong display box in a stylesheet-driven test.
    textContent: '[popover] { display: block !important }'
  })
)
