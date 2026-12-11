import { describe, expect, it } from 'vitest'

import { eventKey, matches } from '../../../../shared/chords'
import { parseChord } from '../../../../shared/commands'

const press = (
  key: string,
  code: string,
  mods: Partial<Record<'meta' | 'ctrl' | 'shift' | 'alt', boolean>> = {},
) => ({
  key,
  code,
  metaKey: mods.meta ?? false,
  ctrlKey: mods.ctrl ?? false,
  shiftKey: mods.shift ?? false,
  altKey: mods.alt ?? false,
})

describe('eventKey', () => {
  it('takes letters from the layout, so ⌘Z on AZERTY is still Z', () => {
    expect(eventKey(press('z', 'KeyW'))).toBe('z')
    expect(eventKey(press('P', 'KeyP', { shift: true }))).toBe('p')
  })

  it('takes the physical key when ⌥ or ⇧ changes the character', () => {
    expect(eventKey(press('Ω', 'KeyZ', { alt: true }))).toBe('z')
    expect(eventKey(press('<', 'Comma', { shift: true }))).toBe(',')
    expect(eventKey(press('!', 'Digit1', { shift: true }))).toBe('1')
  })

  it('names keys that print nothing', () => {
    expect(eventKey(press('ArrowUp', 'ArrowUp'))).toBe('up')
    expect(eventKey(press('Enter', 'NumpadEnter'))).toBe('enter')
    expect(eventKey(press('F2', 'F2'))).toBe('f2')
  })
})

describe('matches', () => {
  it('reads mod as ⌘ on macOS and Ctrl elsewhere', () => {
    const chord = parseChord('mod+k')
    expect(matches(chord, press('k', 'KeyK', { meta: true }), true)).toBe(true)
    expect(matches(chord, press('k', 'KeyK', { ctrl: true }), true)).toBe(false)
    expect(matches(chord, press('k', 'KeyK', { ctrl: true }), false)).toBe(true)
  })

  it('needs exactly the modifiers written', () => {
    const chord = parseChord('mod+k')
    expect(matches(chord, press('K', 'KeyK', { meta: true, shift: true }), true)).toBe(false)
    expect(
      matches(parseChord('mod+shift+p'), press('P', 'KeyP', { meta: true, shift: true }), true),
    ).toBe(true)
  })
})
