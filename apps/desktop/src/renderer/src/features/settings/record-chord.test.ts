import { describe, expect, it } from 'vitest'

import { recordChord } from './record-chord'

const press = (
  key: string,
  code: string,
  mods: Partial<Record<'meta' | 'ctrl' | 'alt' | 'shift', boolean>> = {},
) => ({
  key,
  code,
  metaKey: mods.meta ?? false,
  ctrlKey: mods.ctrl ?? false,
  altKey: mods.alt ?? false,
  shiftKey: mods.shift ?? false,
})

describe('recordChord', () => {
  it('writes a press the way commands write their keys', () => {
    expect(recordChord(press('n', 'KeyN', { meta: true, alt: true }))).toBe('alt+mod+n')
    expect(recordChord(press('P', 'KeyP', { meta: true, shift: true }))).toBe('mod+shift+p')
    expect(recordChord(press('F5', 'F5'))).toBe('f5')
  })

  it('waits while only modifiers are down, and refuses keys that would type', () => {
    expect(recordChord(press('Meta', 'MetaLeft', { meta: true }))).toBeNull()
    expect(recordChord(press('a', 'KeyA'))).toBeNull()
    expect(recordChord(press('A', 'KeyA', { shift: true }))).toBeNull()
  })
})
