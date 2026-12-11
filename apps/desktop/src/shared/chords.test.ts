import { describe, expect, it } from 'vitest'

import { shortcutFor } from './chords'

const press = (key: string, code: string, mods: { meta?: boolean; shift?: boolean } = {}) => ({
  key,
  code,
  metaKey: mods.meta ?? false,
  ctrlKey: false,
  shiftKey: mods.shift ?? false,
  altKey: false,
})

describe('shortcutFor', () => {
  it('finds the app command a ⌘ chord runs', () => {
    expect(shortcutFor(press('l', 'KeyL', { meta: true }), true)).toBe('focusAddress')
  })

  it('tells chords apart by Shift', () => {
    expect(shortcutFor(press('r', 'KeyR', { meta: true }), true)).toBe('refresh')
    expect(shortcutFor(press('R', 'KeyR', { meta: true, shift: true }), true)).toBe('hardRefresh')
  })

  it('leaves keys without ⌘ or Ctrl to the page', () => {
    expect(shortcutFor(press('ArrowDown', 'ArrowDown'), true)).toBeUndefined()
    expect(shortcutFor(press('f', 'KeyF'), true)).toBeUndefined()
  })

  it('leaves editing chords such as ⌘C to the page', () => {
    expect(shortcutFor(press('c', 'KeyC', { meta: true }), true)).toBeUndefined()
  })
})
