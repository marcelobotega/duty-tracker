import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import AppIcon from '~/components/AppIcon.vue'
import { ICONS, type IconName, type IconSize } from '~/icons'
import { appPlugins } from './support/app'

/**
 * The icon vocabulary (#600): one authored map from concept to lucide glyph, reached only through
 * `AppIcon`. The tests below reject a concept that maps to nothing drawn and pin the accessibility
 * rule every icon-only control depends on. That only the mapped glyphs ship is held mechanically:
 * ESLint keeps `@lucide/vue` out of every other module, and TypeScript refuses a key with no glyph.
 */
function render(props: { name: IconName; size?: IconSize; label?: string }) {
  return mount(AppIcon, { props, global: { plugins: appPlugins() } })
}

// The compile-time half of the totality rule, proven by `vue-tsc` in `pnpm verify`: `save` has no
// row in the vocabulary, so it is not an icon name. If the map ever admits it, this line breaks.
// @ts-expect-error — `save` is not a concept in docs/design/wrappers.md § The icon vocabulary.
export const NOT_A_CONCEPT: IconName = 'save'

describe('the icon vocabulary', () => {
  it('draws a glyph for every concept', () => {
    for (const name of Object.keys(ICONS) as IconName[]) {
      const icon = render({ name })

      expect(icon.find('svg').exists(), name).toBe(true)
      // A glyph with no children is an empty `<svg>`: the concept resolves, the drawing does not.
      expect(icon.element.children.length, name).toBeGreaterThan(0)
    }
  })
})

describe('AppIcon', () => {
  it('stays out of the accessibility tree when it carries no label', () => {
    const icon = render({ name: 'create' })

    expect(icon.attributes('aria-hidden')).toBe('true')
    expect(icon.attributes('aria-label')).toBeUndefined()
    expect(icon.attributes('role')).toBeUndefined()
  })

  it('takes a label, so an icon-only control can have an accessible name', () => {
    const icon = render({ name: 'delete', label: 'Delete incident' })

    expect(icon.attributes('role')).toBe('img')
    expect(icon.attributes('aria-label')).toBe('Delete incident')
    expect(icon.attributes('aria-hidden')).toBeUndefined()
  })

  it('treats an empty label as no label, so a bound empty string never names nothing', () => {
    const icon = render({ name: 'create', label: '' })

    expect(icon.attributes('aria-hidden')).toBe('true')
    expect(icon.attributes('role')).toBeUndefined()
  })

  it('treats a whitespace-only label as no label, because that name reads as empty', () => {
    const icon = render({ name: 'create', label: '   ' })

    expect(icon.attributes('aria-hidden')).toBe('true')
    expect(icon.attributes('role')).toBeUndefined()
  })

  it('draws in currentColor, at stroke 2, at the size it is asked for', () => {
    const icon = render({ name: 'settings', size: 24 })

    expect(icon.attributes('stroke')).toBe('currentColor')
    expect(icon.attributes('fill')).toBe('none')
    expect(icon.attributes('stroke-width')).toBe('2')
    expect(icon.attributes('width')).toBe('24')
    expect(icon.attributes('height')).toBe('24')
  })

  it('is 16 px when no size is asked for', () => {
    const icon = render({ name: 'settings' })

    expect(icon.attributes('width')).toBe('16')
    expect(icon.attributes('height')).toBe('16')
    expect(icon.attributes('viewBox')).toBe('0 0 24 24')
  })
})
