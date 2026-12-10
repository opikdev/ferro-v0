import { describe, expect, it } from 'vitest'

import { amountText, dollars, parseDollars } from './money'

describe('dollars', () => {
  it('shows cents, and a tenth of a cent below a cent', () => {
    expect(dollars(9_530_000)).toBe('$9.53')
    expect(dollars(0)).toBe('$0.00')
    expect(dollars(4000)).toBe('$0.004')
  })
})

describe('parseDollars', () => {
  it('reads an amount with or without a dollar sign', () => {
    expect(parseDollars('25')).toBe(25_000_000)
    expect(parseDollars(' $2.50 ')).toBe(2_500_000)
  })

  it('refuses what is not a positive amount', () => {
    expect(parseDollars('')).toBeNull()
    expect(parseDollars('0')).toBeNull()
    expect(parseDollars('-3')).toBeNull()
    expect(parseDollars('ten')).toBeNull()
  })
})

describe('amountText', () => {
  it('shows a budget the way it was typed', () => {
    expect(amountText(25_000_000)).toBe('25')
    expect(amountText(2_500_000)).toBe('2.5')
  })
})
