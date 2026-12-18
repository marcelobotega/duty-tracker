import { describe, expect, it } from 'vitest'
import { operationNames } from '../../../src/contract/names'
import { operations } from '../../../src/contract/operations'

describe('the operation contract', () => {
  // Agreement between `operationNames` and `operations` is enforced twice: the compiler first
  // (`names.ts` defines `OperationName` from the list, and `operations.ts` must satisfy
  // `Record<OperationName, …>`), and here at runtime, so the suite stays red even if that
  // annotation is ever weakened.
  it('declares every channel the preload builds a method for, and nothing else', () => {
    // The preload reads `operationNames` (it must not ship zod); the main process reads the map.
    // Drifting apart would expose a method with no listener, or a listener nothing can reach.
    expect([...operationNames].sort()).toEqual(Object.keys(operations).sort())
  })

  it('names each operation namespace:method, which is how the bridge nests it', () => {
    for (const name of operationNames) {
      expect(name).toMatch(/^[a-z][a-zA-Z]*:[a-z][a-zA-Z]*$/)
    }
  })
})
