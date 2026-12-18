import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'

/** The assets `scripts/make-tray-icons.mjs` draws; `pnpm icons:tray` rewrites them. */
const TRAY = fileURLToPath(new URL('../../../../resources/tray/', import.meta.url))

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

interface Decoded {
  width: number
  height: number
  /** One byte per pixel: the template's alpha. */
  alpha: number[]
  /** Pixels that carry colour; a template image must have none. */
  coloured: number
}

/** Just enough PNG to read back what the icon script wrote: RGBA, filter 0, one IDAT. */
function decode(name: string): Decoded {
  const file = readFileSync(`${TRAY}${name}`)

  expect(file.subarray(0, 8)).toEqual(PNG_SIGNATURE)

  let offset = 8
  let width = 0
  let height = 0
  const data: Buffer[] = []

  while (offset < file.length) {
    const length = file.readUInt32BE(offset)
    const type = file.toString('latin1', offset + 4, offset + 8)
    const body = file.subarray(offset + 8, offset + 8 + length)

    if (type === 'IHDR') {
      width = body.readUInt32BE(0)
      height = body.readUInt32BE(4)
      expect(body[8]).toBe(8) // bit depth
      expect(body[9]).toBe(6) // colour type: RGBA
    }

    if (type === 'IDAT') {
      data.push(body)
    }

    offset += length + 12
  }

  const raw = inflateSync(Buffer.concat(data))
  const alpha: number[] = []
  let coloured = 0

  for (let row = 0; row < height; row += 1) {
    expect(raw[row * (width * 4 + 1)]).toBe(0) // filter: None

    for (let column = 0; column < width; column += 1) {
      const pixel = row * (width * 4 + 1) + 1 + column * 4
      const [red, green, blue, opacity] = [raw[pixel], raw[pixel + 1], raw[pixel + 2], raw[pixel + 3]]

      alpha.push(opacity ?? 0)

      if ((opacity ?? 0) > 0 && (red !== 0 || green !== 0 || blue !== 0)) {
        coloured += 1
      }
    }
  }

  return { width, height, alpha, coloured }
}

/** The @2x icon is the 16-point grid at two pixels per point, so pixel centres land on halves. */
function alphaAtDesignPoint({ width, alpha }: Decoded, x: number, y: number): number {
  return alpha[(y * 2 - 0.5) * width + (x * 2 - 0.5)] ?? 0
}

describe('the menu-bar template icon', () => {
  it('ships a 16×16 template and its @2x partner', () => {
    expect(decode('dutyTemplate.png')).toMatchObject({ width: 16, height: 16 })
    expect(decode('dutyTemplate@2x.png')).toMatchObject({ width: 32, height: 32 })
  })

  it('is alpha only, so macOS can paint it black or white', () => {
    const { alpha, coloured } = decode('dutyTemplate.png')

    // A template image needs both fully transparent and fully inked pixels, and no colour of its
    // own: macOS supplies the black or white.
    expect(alpha).toContain(0)
    expect(alpha).toContain(255)
    expect(coloured).toBe(0)
  })

  it('draws one hand at two o\u2019clock and not the twelve and four o\u2019clock hands it shipped before', () => {
    const icon = decode('dutyTemplate@2x.png')

    // On the hand's cap, inside the ring.
    expect(alphaAtDesignPoint(icon, 10.25, 7.25)).toBe(255)
    // Straight up and down-right: where the old clock face's two hands were.
    expect(alphaAtDesignPoint(icon, 8.25, 5.75)).toBe(0)
    expect(alphaAtDesignPoint(icon, 10.75, 9.25)).toBe(0)
  })
})
