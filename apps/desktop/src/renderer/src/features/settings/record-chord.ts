import { eventKey, type KeyEvent } from '../../../../shared/chords'

/** Keys that are only modifiers, which a chord can't end in. */
const MODIFIER_KEYS = new Set(['Meta', 'Control', 'Alt', 'Shift', 'CapsLock', 'Fn'])

/**
 * The chord a key press makes, written as commands write theirs, such as `alt+mod+n`; `null`
 * while only modifiers are down, or for a key that needs ⌘, Ctrl or ⌥ to stay out of typing.
 */
export function recordChord(event: KeyEvent): string | null {
  if (MODIFIER_KEYS.has(event.key)) return null
  const key = eventKey(event)
  const functionKey = /^f\d{1,2}$/.test(key)
  if (!event.metaKey && !event.ctrlKey && !event.altKey && !functionKey) return null
  return [
    event.ctrlKey && 'ctrl',
    event.altKey && 'alt',
    event.metaKey && 'mod',
    event.shiftKey && 'shift',
    key,
  ]
    .filter((part) => part !== false)
    .join('+')
}
