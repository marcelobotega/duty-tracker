import Decimal from 'decimal.js'

/**
 * `bigdecimal.stripTrailingZeros().toPlainString()`: the value without the scale it arrived with —
 * `2.0000` reads `2`, `2.5000` reads `2.5`.
 *
 * Decimal keeps a value's trailing zeros, so a figure that is money, hours or a percentage has to
 * lose its padding on purpose before a screen or a sentence prints it. Hours and money keep their
 * scale (the contract promises it); this is for the places a padded figure would read as noise.
 */
export function plainDecimal(value: Decimal): string {
  return value.toFixed()
}

/** The same dropped scale, from the text an operation answered (`'7.0000'` reads `7`). */
export function plainDecimalText(text: string): string {
  return plainDecimal(new Decimal(text))
}

/**
 * `42`, `42.5`, `0.06700`: a decimal as a person types it, before a schema sees it. No sign and no
 * exponent — every stored value is a non-negative exact decimal, and a form's complaint about a
 * negative rate belongs to the operation that names the field.
 */
export function isDecimalText(text: string): boolean {
  return /^\d+(?:\.\d+)?$/.test(text)
}

/**
 * A typed decimal in the form the contract takes: `'42'` reads `'42.00'`, because every stored value
 * is written with a scale. A value that already carries a point travels as typed — the domain rounds
 * it to the column's scale, and the request's own scale is the one the person wrote.
 */
export function exactDecimalText(text: string): string {
  const trimmed = text.trim()

  return trimmed.includes('.') ? trimmed : `${trimmed}.00`
}
