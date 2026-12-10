import { describe, expect, it } from 'vitest'

import { rank, ranked } from './rank'

describe('rank', () => {
  it('puts a start before a word start before anywhere', () => {
    expect(rank('add', 'Add a pow function')).toBe(0)
    expect(rank('pow', 'Add a pow function')).toBe(1)
    expect(rank('unc', 'Add a pow function')).toBe(2)
    expect(rank('mul', 'Add a pow function')).toBeNull()
  })

  it('finds a word start past an earlier match inside a word', () => {
    expect(rank('test', 'latest test run')).toBe(1)
  })

  it('ignores case and surrounding spaces, and matches everything when empty', () => {
    expect(rank('  CALC ', 'calc.py')).toBe(0)
    expect(rank('', 'anything')).toBe(0)
  })
})

describe('ranked', () => {
  it('orders by tier and keeps the given order within one', () => {
    const labels = ['run the tests', 'Settings', 'reset state', 'set budget']
    expect(ranked('set', labels, (label) => label)).toEqual([
      'Settings',
      'set budget',
      'reset state',
    ])
  })
})
