import { describe, expect, it } from 'vitest'
import { APP_CSS, bodyAt, rule, stripComments } from './support/app-css'

/**
 * The footer menu's motion contract (#677), read from `app.css` as text.
 *
 * The popup's rise, its shortened exit, the corner it grows from and the reduced-motion variant are
 * values a DOM suite cannot see: happy-dom applies no stylesheet. The renderer's behaviour suite
 * proves the markup and the focus lifecycle; this one pins the numbers the ticket fixed, so a
 * re-time or a lost `pointer-events` fails here rather than in the window.
 */

describe('the footer menu’s geometry (#677)', () => {
  it('keeps a 36 px footer row at the foot of the sidebar', () => {
    const row = rule('.app-shell__footer-menu')

    expect(row).toContain('height: 36px')
    expect(row).toContain('align-items: center')
  })

  it('gives the sidebar a row for it in both modes', () => {
    expect(rule('.app-shell__sidebar-inner')).toContain(
      'grid-template-rows: auto minmax(0, 1fr) auto'
    )
    expect(rule('.app-shell__sidebar-inner--settings')).toContain(
      'grid-template-rows: minmax(0, 1fr) auto'
    )
  })
})

describe('the footer menu’s spacing (#677)', () => {
  it('is a roomy 240 px destination list, not a compact row menu', () => {
    const corner = rule('.app-menu--corner')

    expect(corner).toContain('width: 240px')
    expect(corner).toContain('padding: 6px')
    expect(corner).toContain('box-shadow: 0 12px 32px rgb(0 0 0 / 0.18)')
  })

  it('gives its rows 36 px and a wider icon gap than the row menus', () => {
    const item = rule('.app-menu--corner .app-menu__item')

    expect(item).toContain('height: auto')
    expect(item).toContain('min-height: 36px')
    expect(item).toContain('padding: 0 10px')
    expect(rule(".app-menu--corner .app-menu__item [data-slot='menu-item-icon']")).toContain(
      'margin-inline-end: 12px'
    )
  })
})

describe('the footer menu’s motion (#677)', () => {
  it('grows from the bottom-start corner over 180/120 ms', () => {
    const corner = rule('.app-menu--corner')

    expect(corner).toContain('transform-origin: bottom left')
    expect(corner).toContain('transition: transform 180ms ease-out, opacity 120ms ease-out')
  })

  it('starts 36 px low and transparent, so the menu rises into place', () => {
    const starting = rule('.app-menu--corner[data-starting-style]')

    expect(starting).toContain('opacity: 0')
    expect(starting).toContain('transform: translateY(36px)')
  })

  it('leaves in 150/120 ms without eating a click', () => {
    const ending = rule('.app-menu--corner[data-ending-style]')

    expect(ending).toContain('opacity: 0')
    expect(ending).toContain('pointer-events: none')
    expect(ending).toContain('transition: transform 150ms ease-out, opacity 120ms ease-out')
  })

  it('carries no translate at all under reduced motion', () => {
    const source = stripComments(APP_CSS)
    const reduced = source.indexOf('@media (prefers-reduced-motion: reduce)')
    const block = bodyAt(source, source.indexOf('{', reduced))

    expect(block).toContain('transition: opacity 120ms ease-out')
    expect(block).toContain('transform: none')
    expect(block).not.toContain('translateY')
  })

  it('suppresses the hover wash until the pointer moves', () => {
    const entering = rule('.app-menu--corner[data-entering] .app-menu__item:is(:hover, [data-highlighted])')

    expect(entering).toContain('background: transparent')
  })

  it('drops the exit animation when the sidebar is being hidden', () => {
    const instant = rule('.app-menu--corner.app-menu--instant[data-ending-style]')

    expect(instant).toContain('transition: none')
    expect(instant).toContain('pointer-events: none')
  })
})
