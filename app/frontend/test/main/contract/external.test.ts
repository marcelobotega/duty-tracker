import { describe, expect, it } from 'vitest'
import { externalOpenRequestSchema } from '../../../src/contract/external'

describe('the external:open contract', () => {
  it('accepts a url string', () => {
    expect(externalOpenRequestSchema.parse({ url: 'https://example.com/' })).toEqual({
      url: 'https://example.com/'
    })
  })

  it('refuses a missing or non-string url', () => {
    expect(externalOpenRequestSchema.safeParse({}).success).toBe(false)
    expect(externalOpenRequestSchema.safeParse({ url: 42 }).success).toBe(false)
  })
})
