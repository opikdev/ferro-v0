import { describe, expect, it } from 'vitest'

import { type Box, inRightBand, zoneAt } from './drag'

// A 1000×600 card body at the origin: bands are 160px across (capped) and 120px down.
const RECT: Box = { left: 0, top: 0, right: 1000, bottom: 600, width: 1000, height: 600 }

describe('zoneAt', () => {
  it('splits from the band along each edge', () => {
    expect(zoneAt(100, 300, RECT)).toBe('left')
    expect(zoneAt(900, 300, RECT)).toBe('right')
    expect(zoneAt(500, 50, RECT)).toBe('top')
    expect(zoneAt(500, 560, RECT)).toBe('bottom')
  })

  it('adds a tab from the middle', () => {
    expect(zoneAt(500, 300, RECT)).toBe('center')
    expect(zoneAt(170, 300, RECT)).toBe('center')
  })

  it('picks the nearer edge in a corner, relative to each band', () => {
    expect(zoneAt(10, 100, RECT)).toBe('left')
    expect(zoneAt(150, 10, RECT)).toBe('top')
  })

  it('keeps bands at least 48px on a small card', () => {
    const small: Box = { left: 0, top: 0, right: 200, bottom: 200, width: 200, height: 200 }
    expect(zoneAt(45, 100, small)).toBe('left')
  })
})

describe('inRightBand', () => {
  it('is the right edge band, 20% held between 48px and 160px', () => {
    expect(inRightBand(900, RECT)).toBe(true)
    expect(inRightBand(830, RECT)).toBe(false)
    const small: Box = { left: 0, top: 0, right: 200, bottom: 200, width: 200, height: 200 }
    expect(inRightBand(160, small)).toBe(true)
    expect(inRightBand(150, small)).toBe(false)
  })
})
