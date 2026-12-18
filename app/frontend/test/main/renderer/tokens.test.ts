import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { TITLEBAR_HEIGHT } from '../../../src/contract/window'

// The guard test for the token contract (#615). It pins `assets/css/tokens.css` against the rules in
// `docs/design/tokens.md` and `docs/design/accessibility.md`: three tiers, no colour literal outside
// the stylesheets, every alias resolving, every promised contrast pair measured, and the one number
// main and the renderer must agree on. It touches no component; it reads the source as text so a
// comment cannot excuse a drift.
//
// It reads the renderer's files, so it lives with the other source checks in `test/main/renderer/`:
// the window has no Node and cannot read its own source, but `pnpm verify` can (`CODING_STANDARDS.md`
// § Where a test lives).
const RENDERER = join(dirname(fileURLToPath(import.meta.url)), '../../../src')
const STYLESHEETS = join(RENDERER, 'assets/css')
const STYLESHEET_PREFIX = `${relative(RENDERER, STYLESHEETS)}/`

const tokensCss = stripComments(readFileSync(join(STYLESHEETS, 'tokens.css'), 'utf8'))

// The sixteen semantics, in the order `docs/design/tokens.md` names them. The list is the
// contract's, not the stylesheet's: a new semantic must be added here as well as to the doc.
const SEMANTICS = [
  'canvas',
  'panel',
  'field',
  'rule',
  'rule-strong',
  'ink',
  'muted',
  'hover',
  'focus',
  'scrim',
  'attention',
  'attention-wash',
  'ok',
  'ok-wash',
  'err',
  'err-wash'
] as const

// `docs/design/tokens.md` § The bridge into ui-sdk. Every line points at a primitive; a literal here
// would be a colour the token tier did not decide.
const BRIDGE: Record<string, string> = {
  '--ui-background': '--canvas',
  '--ui-foreground': '--ink',
  '--ui-muted': '--hover',
  '--ui-muted-foreground': '--muted',
  '--ui-border': '--rule',
  '--ui-input': '--rule-strong',
  '--ui-primary': '--ink',
  '--ui-primary-foreground': '--canvas',
  '--ui-destructive': '--err',
  '--ui-ring': '--focus',
  '--ui-ring-border': '--focus',
  '--ui-overlay': '--scrim',
  '--ui-font-sans': '--font-sans',
  '--ui-font-mono': '--font-mono'
}

// `docs/design/tokens.md` § The pairs the contract promises. Text clears 4.5 : 1; a control edge and
// the focus ring clear 3 : 1. The scheme is measured separately, so a pair that passes in one and
// fails in the other fails the test.
const TEXT_RATIO = 4.5
const NON_TEXT_RATIO = 3

type Pair = { foreground: string; background: string; minimum: number; what: string }

const SURFACES = ['canvas', 'panel', 'field'] as const

const PAIRS: Pair[] = [
  ...SURFACES.flatMap((background): Pair[] => [
    { foreground: 'ink', background, minimum: TEXT_RATIO, what: 'body text' },
    { foreground: 'muted', background, minimum: TEXT_RATIO, what: 'secondary text' },
    { foreground: 'rule-strong', background, minimum: NON_TEXT_RATIO, what: 'a control edge' },
    { foreground: 'focus', background, minimum: NON_TEXT_RATIO, what: 'the focus ring' }
  ]),
  { foreground: 'ink', background: 'hover', minimum: TEXT_RATIO, what: 'a row under the pointer' },
  { foreground: 'ink', background: 'attention-wash', minimum: TEXT_RATIO, what: 'a label on an attention wash' },
  { foreground: 'ink', background: 'ok-wash', minimum: TEXT_RATIO, what: 'a label on an ok wash' },
  { foreground: 'ink', background: 'err-wash', minimum: TEXT_RATIO, what: 'a label on an err wash' },
  { foreground: 'attention', background: 'attention-wash', minimum: TEXT_RATIO, what: 'an attention badge' },
  { foreground: 'ok', background: 'ok-wash', minimum: TEXT_RATIO, what: 'an ok badge' },
  { foreground: 'err', background: 'err-wash', minimum: TEXT_RATIO, what: 'an err badge' },
  { foreground: 'attention', background: 'canvas', minimum: TEXT_RATIO, what: 'an attention figure' },
  { foreground: 'ok', background: 'canvas', minimum: TEXT_RATIO, what: 'an ok figure' },
  { foreground: 'err', background: 'canvas', minimum: TEXT_RATIO, what: 'an err figure' }
]

// The primitives are what `:root` declares: everything except the measured title bar and the bridge.
const root = blockOf(tokensCss, /:root\s*(?=\{)/)
const rootDeclarations = declarationsOf(root)
const primitives = new Map(
  rootDeclarations.filter(
    ([name]) => name !== '--titlebar-height' && !name.startsWith('--ui-')
  )
)

const theme = blockOf(tokensCss, /@theme\s+inline\s*(?=\{)/)
const aliases = new Map(
  declarationsOf(theme).filter(
    ([name]) =>
      name.startsWith('--color-') && !['--color-*', '--color-transparent', '--color-current'].includes(name)
  )
)

// `:root` also declares the ui-sdk icon masks; their `url()` values are not colours and are skipped
// by name above. `--titlebar-height` is the one measured constant, compared with main's.
const titlebar = rootDeclarations.find(([name]) => name === '--titlebar-height')?.[1]

// Every custom-property declaration in the file, wherever it sits. A later block (or a second
// line in this one) redeclaring a primitive or the title-bar height would silently win the
// cascade over the `:root` block parsed above, so the guard counts all of them, not just the
// first block's. The scheme blocks below `:root` declare only `color-scheme` and match nothing.
const allDeclarationNames = [...tokensCss.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((match) => match[1]!)
const titlebarDeclarations = [...tokensCss.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;}]+)/g)]
  .filter((match) => match[1] === '--titlebar-height')
  .map((match) => match[2]!.trim())

describe('the token guard', () => {
  it('declares each primitive as one light-dark() pair', () => {
    expect([...primitives.keys()].sort()).toEqual([...SEMANTICS].map((name) => `--${name}`).sort())

    for (const [name, value] of primitives) {
      expect(lightDarkOf(value, name)).toHaveLength(2)
      expect(
        allDeclarationNames.filter((declared) => declared === name),
        `${name} is declared more than once in tokens.css; the later declaration wins`
      ).toHaveLength(1)
    }
  })

  it('aliases every semantic to a primitive that exists', () => {
    expect([...aliases.keys()].sort()).toEqual(
      SEMANTICS.map((name) => `--color-${name}`).sort()
    )

    for (const [name, value] of aliases) {
      const reference = /^var\((--[a-z0-9-]+)\)$/.exec(value.trim())
      expect(reference, `${name} must alias a bare primitive, not ${value}`).not.toBeNull()
      expect(primitives.has(reference![1]!), `${name} aliases ${reference![1]}, which no primitive declares`).toBe(
        true
      )
    }
  })

  it('points the bridge at the primitives the contract names', () => {
    const bridge = new Map(
      rootDeclarations.filter(([name]) => name.startsWith('--ui-') && BRIDGE[name])
    )

    expect([...bridge.keys()].sort()).toEqual(Object.keys(BRIDGE).sort())

    for (const [name, expected] of Object.entries(BRIDGE)) {
      expect(bridge.get(name)?.trim(), `${name} must point at ${expected}`).toBe(`var(${expected})`)
    }

    // Anything else in the bridge is a literal ui-sdk owns (radii, spacing, type). A `var()` there
    // must not reach a name nothing declares.
    for (const [name, value] of rootDeclarations.filter(([name]) => name.startsWith('--ui-'))) {
      const reference = /var\((--[a-z0-9-]+)\)/.exec(value)
      if (!reference) continue
      expect(
        primitives.has(reference[1]!) || reference[1]!.startsWith('--font-'),
        `${name} reaches ${reference[1]}, which nothing declares`
      ).toBe(true)
    }
  })

  it('keeps the title-bar height equal to the constant main passes to the overlay', () => {
    // Exactly one declaration, file-wide: a duplicate (in this block or a later one) would be the
    // effective value, and the first one is not necessarily it.
    expect(titlebarDeclarations, `--titlebar-height is declared ${titlebarDeclarations.length} times`).toHaveLength(1)
    expect(titlebar, '--titlebar-height is missing from the :root block').toBe(titlebarDeclarations[0])

    const declared = /^(\d+(?:\.\d+)?)px$/.exec(titlebar?.trim() ?? '')

    expect(declared, `--titlebar-height is ${titlebar}, not a px length`).not.toBeNull()
    expect(
      Number(declared![1]),
      `tokens.css says ${titlebar}; contract/window.ts says ${TITLEBAR_HEIGHT}px`
    ).toBe(TITLEBAR_HEIGHT)
  })

  it('meets every documented contrast pair, in both schemes', () => {
    const ratio = (foreground: string, background: string, scheme: 0 | 1): number => {
      const foregroundValue = lightDarkOf(primitives.get(`--${foreground}`)!, `--${foreground}`)[scheme]
      const backgroundValue = lightDarkOf(primitives.get(`--${background}`)!, `--${background}`)[scheme]
      return contrastOf(parseColor(foregroundValue), parseColor(backgroundValue))
    }

    for (const { foreground, background, minimum, what } of PAIRS) {
      for (const [scheme, label] of [
        [0, 'light'],
        [1, 'dark']
      ] as const) {
        const measured = ratio(foreground, background, scheme)
        expect(
          measured,
          `--${foreground} on --${background} (${label}, ${what}) is ${measured.toFixed(2)} : 1, below ${minimum} : 1`
        ).toBeGreaterThanOrEqual(minimum)
      }
    }
  })

  it('lets no primitive out of the stylesheets', () => {
    // A primitive is used through `var()` or written as a declaration; prose in a comment that names
    // one (`SourceList.vue` explains that the current row is `--ink`) is documentation, not a tier
    // violation. The scan therefore reads the two forms that reach the cascade.
    const offenders = filesOutsideStylesheets().flatMap(([path, source]) =>
      [...withoutComments(source).matchAll(
          /(?:var\(\s*(--[a-z0-9-]+)|(['"])(--[a-z0-9-]+)\2\s*:|(--[a-z0-9-]+)\s*:|\.setProperty\(\s*(['"])(--[a-z0-9-]+)\5)/g
        )]
        .map((match) => match[1] ?? match[3] ?? match[4] ?? match[6])
        .filter((name): name is string => name !== undefined && primitives.has(name))
        .map((name) => `${path}: ${name}`)
    )

    expect(offenders, 'a primitive is used outside assets/css/**; use its --color-* utility').toEqual([])
  })

  it('lets no colour literal out of the stylesheets', () => {
    const offenders = filesOutsideStylesheets().flatMap(([path, source]) =>
      colourLiteralsIn(source).map((literal) => `${path}: ${literal}`)
    )

    expect(
      offenders,
      'a raw colour sits outside assets/css/**; add a token or use a --color-* utility'
    ).toEqual([])
  })
})

function filesOutsideStylesheets(): [string, string][] {
  return readdirSync(RENDERER, { recursive: true, encoding: 'utf8' })
    .filter(
      (path) =>
        /\.(?:ts|vue|css|html)$/.test(path) &&
        !path.startsWith('main/') &&
        !path.startsWith('preload/') &&
        !path.startsWith('contract/') &&
        !path.startsWith(STYLESHEET_PREFIX)
    )
    .map((path) => [path, readFileSync(join(RENDERER, path), 'utf8')])
}

// A comment is not a colour use, and the contract's prose (and the code's own) names issues as
// `#614` — the shape of a hex shorthand. Strip comments before looking for literals, so a real
// `#000` fails while an issue reference does not.
function withoutComments(source: string): string {
  let output = ''
  let stringQuote: string | null = null
  let inTemplate = false
  const expressionDepths: number[] = []

  for (let at = 0; at < source.length; at++) {
    const char = source[at]!
    const next = source[at + 1] ?? ''

    if (stringQuote) {
      output += char
      if (char === '\\') output += source[++at] ?? ''
      else if (char === stringQuote) stringQuote = null
      continue
    }
    if (inTemplate) {
      output += char
      if (char === '\\') output += source[++at] ?? ''
      else if (char === '`') inTemplate = false
      else if (char === '$' && next === '{') {
        output += source[++at]
        expressionDepths.push(1)
        inTemplate = false
      }
      continue
    }

    // Code (top level, or inside a template expression).
    if (char === '/' && next === '*') {
      const end = source.indexOf('*/', at + 2)
      at = end < 0 ? source.length : end + 1
      output += ' '
      continue
    }
    if (char === '<' && source.startsWith('<!--', at)) {
      const end = source.indexOf('-->', at + 4)
      at = end < 0 ? source.length : end + 2
      output += ' '
      continue
    }
    if (char === '/' && next === '/') {
      const end = source.indexOf('\n', at + 2)
      at = end < 0 ? source.length - 1 : end - 1
      continue
    }
    if (char === '"' || char === "'") {
      stringQuote = char
      output += char
      continue
    }
    if (char === '`') {
      inTemplate = true
      output += char
      continue
    }
    if (expressionDepths.length > 0) {
      if (char === '{') expressionDepths[expressionDepths.length - 1]++
      if (char === '}') {
        const depth = expressionDepths[expressionDepths.length - 1]! - 1
        if (depth === 0) {
          expressionDepths.pop()
          inTemplate = true
        } else {
          expressionDepths[expressionDepths.length - 1] = depth
        }
      }
    }
    output += char
  }
  return output
}

function colourLiteralsIn(source: string): string[] {
  const code = withoutComments(source)
  const functions = [...code.matchAll(/\b(?:oklch|rgba?|hsla?)\(/g)].map((match) => match[0])
  const hexes = [...code.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((match) => match[0])
  return [...functions, ...hexes]
}

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

// The content of the first block whose selector matches. Balanced braces, because a declaration may
// carry a function whose body has a brace only in principle, and the blocks here have none: the scan
// keeps the parse honest either way.
function blockOf(css: string, selector: RegExp): string {
  const match = selector.exec(css)
  if (!match) throw new Error(`No block matched ${selector}`)
  const open = css.indexOf('{', match.index + match[0].length - 1)
  let depth = 0
  for (let at = open; at < css.length; at++) {
    if (css[at] === '{') depth++
    if (css[at] === '}') {
      depth--
      if (depth === 0) return css.slice(open + 1, at)
    }
  }
  throw new Error(`The block matched by ${selector} never closed`)
}

function declarationsOf(body: string): [string, string][] {
  return splitTopLevel(body, ';')
    .map((declaration) => {
      const colon = declaration.indexOf(':')
      if (colon < 0) return null
      const name = declaration.slice(0, colon).trim()
      return name.startsWith('--') ? ([name, declaration.slice(colon + 1).trim()] as [string, string]) : null
    })
    .filter((declaration): declaration is [string, string] => declaration !== null)
}

function lightDarkOf(value: string, name: string): string[] {
  const pair = /^light-dark\(([\s\S]*)\)$/.exec(value.trim())
  if (!pair) throw new Error(`${name} is not a light-dark() pair: ${value}`)
  const parts = splitTopLevel(pair[1]!, ',')
  if (parts.length !== 2 || parts.some((part) => part === '')) {
    throw new Error(`${name} must be a light-dark() pair of two nonempty values: ${value}`)
  }
  return parts
}

// Split on a separator that is not inside a function call, a url() or a string.
function splitTopLevel(value: string, separator: string): string[] {
  const parts: string[] = []
  let depth = 0
  let quote: string | null = null
  let current = ''

  for (let at = 0; at < value.length; at++) {
    const char = value[at]!
    if (quote) {
      current += char
      if (char === quote && value[at - 1] !== '\\') quote = null
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      current += char
      continue
    }
    if (char === '(') depth++
    if (char === ')') depth--
    if (char === separator && depth === 0) {
      parts.push(current.trim())
      current = ''
      continue
    }
    current += char
  }

  // The final part is pushed even when empty, so `light-dark(#fff,)` reads as two parts with an
  // empty second one rather than one part; callers that split declarations filter the empties.
  parts.push(current.trim())
  return parts
}

type Linear = [number, number, number]

function parseColor(value: string): Linear {
  const colour = value.trim()
  if (colour.startsWith('#')) return hexToLinear(colour)

  const oklch = /^oklch\(([\s\S]*)\)$/.exec(colour)
  if (oklch) {
    const [channels, alpha] = splitTopLevel(oklch[1]!, '/')
    // As with hex, a nonopaque alpha has no backdrop to composite against in a contrast pair.
    // `--scrim` carries alpha and is measured nowhere, so it never reaches this parser.
    if (alpha !== undefined && alpha.trim() !== '1' && alpha.trim() !== '100%') {
      throw new Error(`${colour} carries alpha; a contrast pair needs an opaque value`)
    }
    const [lightness, chroma, hue] = channels!.trim().split(/\s+/).map(Number)
    return oklchToLinear(lightness!, chroma!, hue!)
  }

  throw new Error(`The guard cannot measure ${colour}: it reads hex and oklch()`)
}

// A raw colour with alpha has no backdrop to composite against, so the parser rejects it rather than
// guessing. No pair the contract promises uses one.
function hexToLinear(hex: string): Linear {
  const digits = hex.slice(1)
  const expanded =
    digits.length === 3 || digits.length === 4
      ? digits
          .split('')
          .map((digit) => digit + digit)
          .join('')
      : digits

  if (expanded.length !== 6 && expanded.length !== 8) {
    throw new Error(`${hex} is not a 3-, 4-, 6- or 8-digit hex colour`)
  }
  if (expanded.length === 8 && expanded.slice(6) !== 'ff') {
    throw new Error(`${hex} carries alpha; a contrast pair needs an opaque value`)
  }

  const channels = [0, 2, 4].map((offset) => {
    const channel = Number.parseInt(expanded.slice(offset, offset + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })

  return channels as Linear
}

// CSS Color 4's OKLCH → linear sRGB. The primitives are authored in OKLCH, and relative luminance is
// defined on linear sRGB, so the conversion is the one step between the token and its ratio.
function oklchToLinear(lightness: number, chroma: number, hue: number): Linear {
  const radians = (hue * Math.PI) / 180
  const a = chroma * Math.cos(radians)
  const b = chroma * Math.sin(radians)

  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3

  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  ]
}

function luminance([red, green, blue]: Linear): number {
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

function contrastOf(foreground: Linear, background: Linear): number {
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a)
  return (lighter! + 0.05) / (darker! + 0.05)
}
