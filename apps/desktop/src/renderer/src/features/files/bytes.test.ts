import { describe, expect, it } from 'vitest'

import { bytes } from './bytes'

describe('bytes', () => {
  it('reads sizes in the unit people use', () => {
    expect(bytes(0)).toBe('0 bytes')
    expect(bytes(1)).toBe('1 byte')
    expect(bytes(1023)).toBe('1023 bytes')
    expect(bytes(1024)).toBe('1 KB')
    expect(bytes(48_213)).toBe('47 KB')
    expect(bytes(1024 * 1024)).toBe('1 MB')
    expect(bytes(5.25 * 1024 * 1024)).toBe('5.3 MB')
  })
})
