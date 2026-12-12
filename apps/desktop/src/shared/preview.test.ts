import { describe, expect, it } from 'vitest'

import {
  isWebAddress,
  previewPartition,
  PREVIEW_PARTITION,
  readAddress,
  shownAddress,
} from './preview'

const CURRENT = 'http://localhost:5173/settings?tab=theme'

describe('preview addresses', () => {
  it('shows web pages only', () => {
    expect(isWebAddress('http://localhost:5173/')).toBe(true)
    expect(isWebAddress('https://example.com/')).toBe(true)
    expect(isWebAddress('file:///etc/hosts')).toBe(false)
    expect(isWebAddress('javascript:alert(1)')).toBe(false)
    expect(isWebAddress('about:blank')).toBe(false)
    expect(isWebAddress('not a url')).toBe(false)
  })

  it('reads what the user typed', () => {
    expect(readAddress('/login', CURRENT)).toBe('http://localhost:5173/login')
    expect(readAddress('/login', null)).toBeNull()
    expect(readAddress('/login', 'about:blank')).toBeNull()
    expect(readAddress('localhost:3000/a', CURRENT)).toBe('http://localhost:3000/a')
    expect(readAddress('127.0.0.1:8000', CURRENT)).toBe('http://127.0.0.1:8000/')
    expect(readAddress('https://localhost:8443', CURRENT)).toBe('https://localhost:8443/')
    expect(readAddress('example.com', CURRENT)).toBe('https://example.com/')
    expect(readAddress('http://example.com', CURRENT)).toBe('http://example.com/')
    expect(readAddress('https://docs.rs/x', CURRENT)).toBe('https://docs.rs/x')
    expect(readAddress('javascript:alert(1)', CURRENT)).toBeNull()
    expect(readAddress('file:///etc/hosts', CURRENT)).toBeNull()
    expect(readAddress('just words', CURRENT)).toBeNull()
    expect(readAddress('  ', CURRENT)).toBeNull()
  })

  it('shows addresses without the scheme', () => {
    expect(shownAddress(CURRENT)).toBe('localhost:5173/settings?tab=theme')
    expect(shownAddress('http://localhost:5173/')).toBe('localhost:5173')
    expect(shownAddress('https://example.com/a')).toBe('example.com/a')
    expect(shownAddress('about:blank')).toBe('')
  })

  it('keeps each project in a partition of its own', () => {
    expect(previewPartition('p-ferro')).toBe('persist:ferro-preview-p-ferro')
    expect(previewPartition('a/b c')).toBe('persist:ferro-preview-a_b_c')
    expect(PREVIEW_PARTITION.test(previewPartition('a/b c'))).toBe(true)
    expect(PREVIEW_PARTITION.test('persist:other')).toBe(false)
  })
})
