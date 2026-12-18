/**
 * The window chrome's one measured number (#608): the native title-bar band's height, in CSS pixels.
 *
 * It lives in `contract/` so the shell and the renderer can read the same value: the macOS shell
 * uses it for the invisible title band and `tokens.css` declares it as `--titlebar-height`. The
 * guard test compares them. A drift is a visible misalignment of the traffic lights
 * (`docs/design/shell.md` § Window chrome), so the number is written once and read everywhere.
 */
export const TITLEBAR_HEIGHT = 44
