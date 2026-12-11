import { COMMANDS, type Chord, type CommandId, isCommandId, parseChord } from './commands'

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

/** The parts of a key press a chord reads, as a DOM `KeyboardEvent` has them. */
export interface KeyEvent {
  key: string
  code: string
  metaKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
}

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

/** Whether `event` is `chord`: `mod` is ⌘ on macOS, Ctrl elsewhere. */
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

const SHORTCUTS = Object.entries(COMMANDS).flatMap(([id, command]) =>
  isCommandId(id)
    ? command.keys
        .map(parseChord)
        .flatMap((chord) => (chord.mod || chord.ctrl ? [{ id, chord }] : []))
    : [],
)

/**
 * The app command a ⌘ or Ctrl chord runs. A page in Preview gets the keys first, so these are
 * sent on to the window; keys without them stay the page's.
 */
export function shortcutFor(event: KeyEvent, mac: boolean): CommandId | undefined {
  return SHORTCUTS.find(({ chord }) => matches(chord, event, mac))?.id
}
