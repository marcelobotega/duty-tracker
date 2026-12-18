import { describe, expect, it } from 'vitest'
import { APP_CSS, rule, stripComments } from './support/app-css'

/**
 * The calendar popup's surface contract (#603), read from `app.css` as text.
 *
 * happy-dom applies no stylesheet, so the renderer's behaviour suite cannot see the popup's panel,
 * its shadow or the selected day's treatment. This suite pins those tokens the way the footer
 * menu's does, so a restyle that drops the selection wash or the lift fails here, not in the window.
 */
describe('the calendar popup’s surface (#603)', () => {
  it('is a lifted panel on the shared tokens', () => {
    const content = rule('.app-datetime__calendar')

    expect(content).toContain('background: var(--panel)')
    expect(content).toContain('border: 1px solid var(--rule)')
    expect(content).toContain('border-radius: var(--radius-md)')
    expect(content).toContain('box-shadow: 0 12px 32px rgb(0 0 0 / 0.18)')
  })

  it('marks the selected day solid and today with a ring', () => {
    expect(rule('.app-datetime__calendar-day[data-selected]')).toContain('background: var(--ink)')
    expect(rule('.app-datetime__calendar-day[data-today]')).toContain('box-shadow: inset')
    expect(rule('.app-datetime__calendar-day')).toContain('width: 34px')
  })

  it('keeps the calendar trigger inside the field without covering the text', () => {
    // The coupled pair: the trigger sits absolutely inside the field's end, out of the row's
    // flow, and the text's end padding clears the space it occupies. In flow, its negative
    // margin left free space the date text's flex-grow swallowed, pushing the date box past
    // its field's end and over the gap into the time box beside it.
    const trigger = rule(".app-datetime [data-slot='date-picker-trigger']")

    expect(rule('.app-datetime .app-datetime__input')).toContain('padding-inline-end: 44px')
    expect(trigger).toContain('position: absolute')
    expect(trigger).toContain('inset-inline-end: 3px')
    expect(trigger).toContain('margin: 0')
    expect(trigger).not.toContain('margin-inline-start: -')
  })

  it('keeps the active segment’s ink on the hover wash, placeholder included', () => {
    // ui-sdk's own focus ink is its primary-foreground — the canvas colour, near-black in the
    // dark scheme — so the wash and the ink are pinned together for both segment kinds. The
    // tokens suite already proves ink-on-hover clears its ratio in light and in dark.
    const segment = rule(
      ".app-field :is([data-slot='date-input-segment'], [data-slot='time-input-segment']):focus"
    )
    const placeholder = rule(
      ".app-field :is([data-slot='date-input-segment'], [data-slot='time-input-segment']):focus::placeholder"
    )

    expect(segment).toContain('background: var(--hover)')
    expect(segment).toContain('color: var(--ink)')
    expect(placeholder).toContain('color: var(--ink)')
  })

  it('wears the field surface on its text input and on settings time inputs', () => {
    const source = stripComments(APP_CSS)

    expect(source).toContain("[data-slot='date-picker-input']")
    expect(source).toContain(".app-field [data-slot='time-input']")
  })
})
