import { describe, expect, it } from 'vitest'

import { fitDevice } from './devices'

const PHONE = { width: 393, height: 852 }

describe('device screens', () => {
  it('keeps a screen its own size when it fits', () => {
    expect(fitDevice(PHONE, false, { width: 1200, height: 1000 })).toEqual({
      width: 393,
      height: 852,
      scale: 1,
    })
  })

  it('shrinks a screen to fit the card, keeping its shape', () => {
    expect(fitDevice(PHONE, false, { width: 1200, height: 458 })).toEqual({
      width: 197,
      height: 426,
      scale: 0.5,
    })
  })

  it('turns a rotated screen on its side', () => {
    expect(fitDevice(PHONE, true, { width: 1200, height: 1000 })).toEqual({
      width: 852,
      height: 393,
      scale: 1,
    })
  })
})
