export const WINDOW_CANVAS = {
  light: '#f5f7f9',
  dark: '#171b1f'
} as const

export function windowCanvas(dark: boolean): string {
  return dark ? WINDOW_CANVAS.dark : WINDOW_CANVAS.light
}
