import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect } from 'vitest'

/**
 * Reads `app.css` as text for the geometry and surface contracts.
 *
 * happy-dom applies no stylesheet, so a suite that pins a value a DOM test cannot see reads the
 * file instead: comments stripped, declarations folded, one rule at a time.
 */
export const APP_CSS = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../../../../src/assets/css/app.css'),
  'utf8'
)

export function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

/** The body of the block that opens at `open`, scanned to its balanced closing brace, folded. */
export function bodyAt(source: string, open: number): string {
  let depth = 0

  for (let index = open; index < source.length; index++) {
    if (source[index] === '{') depth++
    else if (source[index] === '}' && --depth === 0) {
      return source.slice(open + 1, index).replace(/\s+/g, ' ').trim()
    }
  }

  throw new Error('unbalanced braces in app.css')
}

/** The declarations of the first rule whose selector list starts with `selector`, folded. */
export function rule(selector: string): string {
  const source = stripComments(APP_CSS)
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = new RegExp(`(?:^|\\n)${escaped}(?:\\s*,[^{}]*)?\\s*\\{`).exec(source)

  expect(match, `no rule for ${selector}`).not.toBeNull()

  return bodyAt(source, source.indexOf('{', match?.index ?? 0))
}
