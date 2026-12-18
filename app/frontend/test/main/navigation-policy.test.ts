import { describe, expect, it } from 'vitest'
import { externalUrlFor, isInternalUrl } from '../../src/main/platform/navigation-policy'
import { APP_ORIGIN } from '../../src/main/platform/protocol-rules'

describe('isInternalUrl', () => {
  it('allows the application origin and refuses everything else', () => {
    expect(isInternalUrl('app://bundle/index.html#/', APP_ORIGIN)).toBe(true)
    expect(isInternalUrl('app://bundle/assets/main.js', APP_ORIGIN)).toBe(true)
    expect(isInternalUrl('app://elsewhere/index.html', APP_ORIGIN)).toBe(false)
    expect(isInternalUrl('https://example.com/', APP_ORIGIN)).toBe(false)
    expect(isInternalUrl('not a url', APP_ORIGIN)).toBe(false)
  })
})

describe('externalUrlFor', () => {
  it('hands browsers and mail clients a URL, and refuses every other scheme', () => {
    expect(externalUrlFor('https://example.com/docs?x=1')).toBe('https://example.com/docs?x=1')
    expect(externalUrlFor('http://example.com/')).toBe('http://example.com/')
    expect(externalUrlFor('mailto:someone@example.com')).toBe('mailto:someone@example.com')
    expect(externalUrlFor('javascript:alert(1)')).toBeNull()
    expect(externalUrlFor('file:///etc/passwd')).toBeNull()
    expect(externalUrlFor('app://bundle/index.html')).toBeNull()
    expect(externalUrlFor('nonsense')).toBeNull()
  })
})
