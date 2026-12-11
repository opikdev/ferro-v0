import { describe, expect, it } from 'vitest'

import { match, rank, ranked } from './rank'

describe('rank', () => {
  it('puts the whole label before its start, a word start, anywhere, then letters in order', () => {
    expect(rank('settings', 'Settings')).toBe(0)
    expect(rank('add', 'Add a pow function')).toBe(1)
    expect(rank('pow', 'Add a pow function')).toBe(2)
    expect(rank('unc', 'Add a pow function')).toBe(3)
    expect(rank('apf', 'Add a pow function')).toBe(4)
    expect(rank('mul', 'Add a pow function')).toBeNull()
  })

  it('finds a word start past an earlier match inside a word', () => {
    expect(rank('test', 'latest test run')).toBe(2)
  })

  it('matches letters in order only from three of them, and only close together', () => {
    expect(rank('ap', 'Add a pow function')).toBeNull()
    expect(rank('new', 'Explain the auth flow')).toBeNull()
    expect(rank('pin', 'Split down')).toBeNull()
    expect(match('cfg', 'a c config file')).toEqual({ tier: 4, positions: [4, 7, 9] })
    expect(match('pskey', 'Add passkey sign-in')).toEqual({ tier: 4, positions: [4, 6, 8, 9, 10] })
  })

  it('ignores case and surrounding spaces, and matches everything when empty', () => {
    expect(match('  CALC ', 'calc.py')).toEqual({ tier: 1, positions: [0, 1, 2, 3] })
    expect(rank('', 'anything')).toBe(0)
  })
})

describe('ranked', () => {
  it('orders by tier, tighter letters first, and keeps the given order within one', () => {
    const labels = ['sxextxt', 'Settings', 'run the tests', 'reset state', 'set budget', 'sext']
    expect(ranked('set', labels, (label) => label)).toEqual([
      'Settings',
      'set budget',
      'reset state',
      'sext',
      'sxextxt',
    ])
  })
})
