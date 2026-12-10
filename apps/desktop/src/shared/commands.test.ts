import { describe, expect, it } from 'vitest'

import { COMMANDS, formatChord, parseChord, toAccelerator, toAriaKeys } from './commands'

describe('chords', () => {
  it('reads modifiers and the key', () => {
    expect(parseChord('mod+shift+P')).toEqual({
      mod: true,
      shift: true,
      alt: false,
      ctrl: false,
      key: 'p',
    })
  })

  it('refuses a chord with no key or an unknown modifier', () => {
    expect(() => parseChord('mod+shift')).toThrow('needs a key')
    expect(() => parseChord('hyper+k')).toThrow('unknown modifier "hyper"')
  })

  it('writes them as macOS, Electron and ARIA do', () => {
    expect(formatChord('mod+shift+p')).toBe('⇧⌘P')
    expect(formatChord('ctrl+alt+d')).toBe('⌃⌥D')
    expect(formatChord('mod+enter')).toBe('⌘↵')
    expect(toAccelerator('mod+,')).toBe('CmdOrCtrl+,')
    expect(toAccelerator('mod+shift+enter')).toBe('CmdOrCtrl+Shift+Return')
    expect(toAriaKeys('mod+shift+p')).toBe('Shift+Meta+P')
    expect(toAriaKeys('mod+up')).toBe('Meta+ArrowUp')
  })
})

describe('the command table', () => {
  const bindings = Object.values(COMMANDS).flatMap((command) => command.keys as readonly string[])

  it('has only keys that parse', () => {
    for (const keys of bindings) expect(() => parseChord(keys)).not.toThrow()
  })

  it('gives no two commands the same keys', () => {
    expect(new Set(bindings).size).toBe(bindings.length)
  })
})
