import { describe, expect, it } from 'vitest'

import { ago } from './ago'

const NOW = 10_000_000_000

describe('ago', () => {
  it.each([
    [30_000, 'just now'],
    [5 * 60_000, '5m ago'],
    [3 * 3_600_000, '3h ago'],
    [30 * 3_600_000, 'yesterday'],
    [3 * 86_400_000, '3 days ago'],
  ])('reads %i ms back as %s', (back, text) => {
    expect(ago(NOW - back, NOW)).toBe(text)
  })
})
