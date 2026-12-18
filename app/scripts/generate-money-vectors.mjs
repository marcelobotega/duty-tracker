// Generates the money characterisation vectors from the current decimal.js rules
// (money.ts) so the Go port is locked to the JavaScript arithmetic. Run from app/:
//
//   node scripts/generate-money-vectors.mjs
//
// The fixture is written to internal/domain/testdata/money-vectors.json.
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const Decimal = createRequire(join(root, 'frontend', 'package.json'))('decimal.js')
const output = join(root, 'internal', 'domain', 'testdata', 'money-vectors.json')

const rounding = []

function addRounding(operation, scale, inputs) {
  for (const input of inputs) {
    const value = new Decimal(input)
    rounding.push({
      operation,
      input,
      expected: value.toDecimalPlaces(scale, Decimal.ROUND_HALF_UP).toFixed(scale)
    })
  }
}

addRounding('roundMoney', 2, [
  '2.345', '2.344', '2.335', '-2.345', '-2.335', '-0.004', '-0.006',
  '0.005', '-0.005', '15', '1.005', '123456789.995', '-999.995'
])
addRounding('roundHours', 4, [
  '1.23445', '1.23444', '-1.23445', '14.833333333333334',
  '0.30000000000000004', '2.00005', '2.00015', '0', '15'
])
addRounding('roundPercentage', 5, [
  '0.067005', '0.067004', '0.067', '100', '62.123455', '-0.000005'
])
addRounding('roundRatePercentage', 4, [
  '62.5', '62.12345', '62.12344', '100', '999999.99995', '0.00005', '-0.00005'
])

const exactness = [
  ['2', 4],
  ['1.5', 4],
  ['1.5000', 4],
  ['1.5', 0],
  ['0.30000000000000004', 4],
  ['-1.2345', 3],
  ['-1.234', 3],
  ['1.00000', 2]
].map(([input, scale]) => {
  const value = new Decimal(input)
  const truncated = value.toDecimalPlaces(scale, Decimal.ROUND_DOWN)

  if (truncated.equals(value)) {
    return { input, scale, ok: true, expected: value.toFixed(scale) }
  }

  return {
    input,
    scale,
    ok: false,
    value: value.toString(),
    message: `rounding necessary: ${value.toString()} does not fit ${scale} decimal places`
  }
})

const division = [
  ['2', '3'], ['1', '3'], ['100', '3'], ['1', '7'], ['2.5', '0.25'],
  ['0.0001', '3'], ['1e25', '3'], ['1e-25', '3'], ['-2', '3'],
  ['123456789012345678901', '7'], ['1', '999999999999999999999'],
  ['0', '3'], ['-0', '3'], ['1.2345', '100'], ['14.8333', '100'],
  ['0.000000000000000000001', '3'], ['1.2345', '0.000000000000000000001'],
  ['999999.9999', '100'], ['-0.0001', '100']
].map(([dividend, divisor]) => ({
  dividend,
  divisor,
  expected: new Decimal(dividend).div(new Decimal(divisor)).toString()
}))

const rawDoubles = [
  7, 9.5, 14.833333333333334, 24 - 9 - 10 / 60, 0.1 + 0.2,
  1e21, 1e-7, 1e-6, 1e-21, -0, 12345678901234567, 5e-324, 1.7976931348623157e308
]
const fromDouble = rawDoubles.map((raw) => {
  const jsString = String(raw)
  const value = new Decimal(jsString)

  return {
    raw: jsString,
    expected: value.toString(),
    roundHours: value.toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4)
  }
})

const formatting = [2, 15, 1.5, 1.5000, 0.067, 0.06700, 2.345, 2.335, -2.345, 0.0001, 999.995].flatMap(
  (input) => [0, 2, 4, 5].map((scale) => ({
    input: String(input),
    scale,
    expected: new Decimal(String(input)).toFixed(scale)
  }))
)

const vectors = {
  generatedBy: 'node scripts/generate-money-vectors.mjs',
  decimalVersion: '10.6.0',
  rounding,
  exactness,
  division,
  fromDouble,
  formatting
}

mkdirSync(dirname(output), { recursive: true })
writeFileSync(output, JSON.stringify(vectors, null, 2) + '\n')
console.log(`wrote ${output}`)
