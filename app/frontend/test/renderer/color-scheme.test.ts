import { afterEach, describe, expect, it } from 'vitest'
import { readColorScheme } from '~/color-scheme'
import { failure, installMockBridge, success } from './support/mock-bridge'

describe('the renderer appearance reader', () => {
  afterEach(() => {
    delete document.documentElement.dataset.colorScheme
  })

  it('writes the stored preference onto <html> as data-color-scheme', async () => {
    installMockBridge({ 'theme:get': () => success({ preference: 'dark' }) })

    await readColorScheme()

    expect(document.documentElement.getAttribute('data-color-scheme')).toBe('dark')
  })

  it('writes system as system, not the scheme it resolves to', async () => {
    installMockBridge({ 'theme:get': () => success({ preference: 'system' }) })

    await readColorScheme()

    expect(document.documentElement.getAttribute('data-color-scheme')).toBe('system')
  })

  it('leaves the attribute alone when the read fails', async () => {
    document.documentElement.dataset.colorScheme = 'light'
    installMockBridge({
      'theme:get': () => failure('INTERNAL', 'The operation failed unexpectedly.')
    })

    await expect(readColorScheme()).rejects.toThrow()

    expect(document.documentElement.getAttribute('data-color-scheme')).toBe('light')
  })
})
