import { expect, test } from 'vitest'

import { contextLevel, tokens } from './context-level'

test('the ring stays away until half the context is used', () => {
  expect(contextLevel({ used: 99_000, window: 200_000 })).toBeNull()
  expect(contextLevel({ used: 100_000, window: 200_000 })).toBe('calm')
  expect(contextLevel({ used: 160_000, window: 200_000 })).toBe('filling')
  expect(contextLevel({ used: 190_000, window: 200_000 })).toBe('full')
})

test('an unknown window shows no ring', () => {
  expect(contextLevel({ used: 5, window: 0 })).toBeNull()
})

test('token counts read short', () => {
  expect(tokens(840)).toBe('840')
  expect(tokens(166_400)).toBe('166k')
  expect(tokens(1_000_000)).toBe('1M')
  expect(tokens(1_250_000)).toBe('1.3M')
})
