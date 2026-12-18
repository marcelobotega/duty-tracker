/**
 * The window chrome's one measured number (#608): the native title-bar band's height, in CSS pixels.
 *
 * It lives in `contract/` so the two places that must agree can read it without importing Electron —
 * main passes it as `titleBarOverlay.height` and `tokens.css` declares it as `--titlebar-height` — and
 * the guard test compares them. A drift is a visible misalignment of the traffic lights
 * (`docs/design/shell.md` § Window chrome), so the number is written once and read everywhere.
 */
export const TITLEBAR_HEIGHT = 44
