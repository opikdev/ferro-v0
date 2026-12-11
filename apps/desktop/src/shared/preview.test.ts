import { describe, expect, it } from 'vitest'

import {
  isLocalAddress,
  previewPartition,
  PREVIEW_PARTITION,
  readAddress,
  shownAddress,
} from './preview'

const CURRENT = 'http://localhost:5173/settings?tab=theme'

describe('preview addresses', () => {
  it('shows only pages on this Mac', () => {
    expect(isLocalAddress('http://localhost:5173/')).toBe(true)
    expect(isLocalAddress('https://127.0.0.1:8443/a')).toBe(true)
    expect(isLocalAddress('http://[::1]:3000/')).toBe(true)
    expect(isLocalAddress('https://example.com/')).toBe(false)
    expect(isLocalAddress('http://localhost.evil.com/')).toBe(false)
    expect(isLocalAddress('file:///etc/hosts')).toBe(false)
    expect(isLocalAddress('not a url')).toBe(false)
  })

  it('reads what the user typed', () => {
    expect(readAddress('/login', CURRENT)).toEqual({ show: 'http://localhost:5173/login' })
    expect(readAddress('/login', null)).toBeNull()
    expect(readAddress('localhost:3000/a', CURRENT)).toEqual({ show: 'http://localhost:3000/a' })
    expect(readAddress('https://localhost:8443', CURRENT)).toEqual({
      show: 'https://localhost:8443/',
    })
    expect(readAddress('example.com', CURRENT)).toEqual({ elsewhere: 'http://example.com/' })
    expect(readAddress('https://docs.rs/x', CURRENT)).toEqual({ elsewhere: 'https://docs.rs/x' })
    expect(readAddress('javascript:alert(1)', CURRENT)).toBeNull()
    expect(readAddress('file:///etc/hosts', CURRENT)).toBeNull()
    expect(readAddress('just words', CURRENT)).toBeNull()
    expect(readAddress('  ', CURRENT)).toBeNull()
  })

  it('shows addresses without the http scheme', () => {
    expect(shownAddress(CURRENT)).toBe('localhost:5173/settings?tab=theme')
    expect(shownAddress('http://localhost:5173/')).toBe('localhost:5173')
    expect(shownAddress('https://localhost:8443/a')).toBe('https://localhost:8443/a')
  })

  it('keeps each project in a partition of its own', () => {
    expect(previewPartition('p-ferro')).toBe('persist:ferro-preview-p-ferro')
    expect(previewPartition('a/b c')).toBe('persist:ferro-preview-a_b_c')
    expect(PREVIEW_PARTITION.test(previewPartition('a/b c'))).toBe(true)
    expect(PREVIEW_PARTITION.test('persist:other')).toBe(false)
  })
})
