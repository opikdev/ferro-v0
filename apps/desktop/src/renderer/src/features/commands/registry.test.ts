import { beforeAll, describe, expect, it, vi } from 'vitest'

import type * as Registry from './registry'

/** Node has no DOM; these stand in for the elements a key can be pressed in. */
class FakeElement {
  constructor(readonly inside = '') {}
  closest(selector: string) {
    return selector === this.inside ? this : null
  }
}
class FakeHTMLElement extends FakeElement {
  isContentEditable = false
}
class FakeTextArea extends FakeHTMLElement {}
class FakeInput extends FakeHTMLElement {
  type = 'text'
}

let registry: typeof Registry

beforeAll(async () => {
  vi.stubGlobal('Element', FakeElement)
  vi.stubGlobal('HTMLElement', FakeHTMLElement)
  vi.stubGlobal('HTMLTextAreaElement', FakeTextArea)
  vi.stubGlobal('HTMLInputElement', FakeInput)
  registry = await import('./registry')
})

function key(name: string, target: unknown = null, meta = true): KeyboardEvent {
  return {
    key: name,
    code: `Key${name.toUpperCase()}`,
    metaKey: meta,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    target,
  } as unknown as KeyboardEvent
}

describe('commandFor', () => {
  it('finds the command a chord is bound to', () => {
    expect(registry.commandFor(key('n'), true)).toBe('newThread')
    expect(registry.commandFor(key('j'), true)).toBe('nextNeedsYou')
    expect(registry.commandFor(key('q'), true)).toBeUndefined()
  })

  it('runs ⌘ commands from a text field, since ⌘ never types', () => {
    expect(registry.commandFor(key('n', new FakeTextArea()), true)).toBe('newThread')
  })

  it('leaves ⌥ chords to a text field, where ⌥↑ moves the caret', () => {
    const altUp = {
      key: 'ArrowUp',
      code: 'ArrowUp',
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: true,
    }
    const press = (target: unknown) => ({ ...altUp, target }) as unknown as KeyboardEvent
    expect(registry.commandFor(press(new FakeElement()), true)).toBe('previousThread')
    expect(registry.commandFor(press(new FakeTextArea()), true)).toBeUndefined()
  })

  it('leaves ⌘K to a focused terminal, which clears with it', () => {
    expect(registry.commandFor(key('k', new FakeElement('.xterm')), true)).toBeUndefined()
    expect(registry.commandFor(key('k', new FakeElement()), true)).toBe('palette')
  })
})

describe('runCommand', () => {
  it('runs the latest handler that takes it, then the one before', () => {
    const ran: string[] = []
    let viewTakes = true
    const stopApp = registry.registerCommand('toggleSidebar', { run: () => ran.push('app') })
    const stopView = registry.registerCommand('toggleSidebar', {
      run: () => ran.push('view'),
      enabled: () => viewTakes,
    })
    registry.runCommand('toggleSidebar')
    viewTakes = false
    registry.runCommand('toggleSidebar')
    stopView()
    stopApp()
    expect(ran).toEqual(['view', 'app'])
    expect(registry.runCommand('toggleSidebar')).toBe(false)
  })
})
