import type { Chord } from '../../../../shared/commands'

const CODE_KEYS: Record<string, string> = {
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  BracketLeft: '[',
  BracketRight: ']',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  Enter: 'enter',
  NumpadEnter: 'enter',
  Escape: 'escape',
  Backspace: 'backspace',
  Delete: 'delete',
  Tab: 'tab',
  Space: 'space',
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
}

type KeyEvent = Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>

/**
 * The key pressed, written as in a chord. Letters come from `key` so other layouts keep their
 * letters; with ⌥ or ⇧ held, macOS changes the character, so the rest come from the physical key.
 */
export function eventKey(event: KeyEvent): string {
  if (!event.altKey && /^[a-z]$/i.test(event.key)) return event.key.toLowerCase()
  if (/^Key[A-Z]$/.test(event.code)) return event.code.slice(3).toLowerCase()
  if (/^Digit\d$/.test(event.code)) return event.code.slice(5)
  if (/^F\d{1,2}$/.test(event.code)) return event.code.toLowerCase()
  return CODE_KEYS[event.code] ?? event.key.toLowerCase()
}

export function matches(chord: Chord, event: KeyEvent, mac: boolean): boolean {
  const mod = mac ? event.metaKey : event.ctrlKey
  const ctrl = mac ? event.ctrlKey : false
  if (!mac && event.metaKey) return false
  return (
    chord.mod === mod &&
    chord.ctrl === ctrl &&
    chord.shift === event.shiftKey &&
    chord.alt === event.altKey &&
    chord.key === eventKey(event)
  )
}

/** Whether typing goes into `target`, where bare keys must stay text. */
export function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return (
    target.isContentEditable ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLInputElement && !['checkbox', 'radio', 'button'].includes(target.type))
  )
}

export function inTerminal(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('.xterm') !== null
}
