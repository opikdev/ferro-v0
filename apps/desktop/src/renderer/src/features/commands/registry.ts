import { matches } from '../../../../shared/chords'
import type { Chord, CommandId } from '../../../../shared/commands'
import { bindings } from '../../../../shared/keymap'
import { inTerminal, isEditable } from './keys'

interface Handler {
  run: () => void
  /** Whether this handler takes the command now; one that declines lets an earlier one run. */
  enabled?: () => boolean
}

/** Keys a terminal keeps for itself, such as ⌘K to clear. */
const TERMINAL_KEYS = new Set(['mod+k'])

const MAC = navigator.userAgent.includes('Mac')

/** The latest handler wins, so a view can take over a command while it is shown. */
const handlers = new Map<CommandId, Handler[]>()

export function registerCommand(id: CommandId, handler: Handler): () => void {
  const list = handlers.get(id) ?? []
  handlers.set(id, [...list, handler])
  return () =>
    handlers.set(
      id,
      (handlers.get(id) ?? []).filter((each) => each !== handler),
    )
}

/** Whether `id` would run now. */
export function canRun(id: CommandId): boolean {
  return (handlers.get(id) ?? []).some((each) => each.enabled?.() ?? true)
}

/** Runs `id`; `false` when nothing takes it now. */
export function runCommand(id: CommandId): boolean {
  const handler = (handlers.get(id) ?? []).findLast((each) => each.enabled?.() ?? true)
  if (!handler) return false
  handler.run()
  return true
}

/** ⌥ alone still edits text (⌥← moves by word), so only ⌘ and Ctrl leave a field alone. */
function typing(chord: Chord): boolean {
  return !chord.mod && !chord.ctrl
}

/** The command `event` asks for where it was pressed, if any. */
export function commandFor(event: KeyboardEvent, mac = MAC): CommandId | undefined {
  // Keys pressed to rebind a command are the recorder's, not the command they run now.
  if (event.target instanceof Element && event.target.closest('[data-key-recorder]'))
    return undefined
  return bindings().find(
    ({ keys, chord }) =>
      matches(chord, event, mac) &&
      !(typing(chord) && isEditable(event.target)) &&
      !(TERMINAL_KEYS.has(keys) && inTerminal(event.target)),
  )?.id
}

/** Runs app commands from the keyboard; capture comes first, so no view swallows them. */
export function startKeymap(): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing) return
    const id = commandFor(event)
    if (id && runCommand(id)) {
      event.preventDefault()
      event.stopPropagation()
    }
  }
  window.addEventListener('keydown', onKeyDown, { capture: true })
  const stopMenu = window.ferro.onCommand(runCommand)
  return () => {
    window.removeEventListener('keydown', onKeyDown, { capture: true })
    stopMenu()
  }
}
