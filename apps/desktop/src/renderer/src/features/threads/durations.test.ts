import { describe, expect, it } from 'vitest'

import { clock, cost, duration, seconds } from './durations'

describe('duration', () => {
  it.each([
    [420, '0.4s'],
    [4290, '4.2s'],
    [42_000, '42s'],
    [134_000, '2m 14s'],
    [180_000, '3m'],
    [3_900_000, '1h 5m'],
    [-5, '0.0s'],
  ])('reads %i ms as %s', (ms, text) => {
    expect(duration(ms)).toBe(text)
  })
})

describe('seconds', () => {
  it('rounds to whole seconds, never below one', () => {
    expect(seconds(300)).toBe('1s')
    expect(seconds(4600)).toBe('5s')
    expect(seconds(75_000)).toBe('1m 15s')
  })
})

describe('clock', () => {
  it('counts minutes and seconds', () => {
    expect(clock(7000)).toBe('0:07')
    expect(clock(760_000)).toBe('12:40')
  })
})

describe('cost', () => {
  it('shows dollars and cents, and less than a cent as such', () => {
    expect(cost(40_000)).toBe('$0.04')
    expect(cost(2_904_000)).toBe('$2.90')
    expect(cost(3000)).toBe('<$0.01')
    expect(cost(0)).toBe('$0.00')
  })
})
