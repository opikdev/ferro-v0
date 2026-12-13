import { COMMANDS, type CommandId, isCommandId, parseChord } from './commands'

/** The keys the user chose in place of a command's own; an empty list unbinds it. */
export type KeyOverrides = Partial<Record<CommandId, readonly string[]>>

let overrides: KeyOverrides = {}
const listeners = new Set<() => void>()

/** The keys that run `id` now: the user's choice, else its own. */
export function keysOf(id: CommandId): readonly string[] {
  return overrides[id] ?? COMMANDS[id].keys
}

export function keyOverrides(): KeyOverrides {
  return overrides
}

export function setKeyOverrides(next: KeyOverrides): void {
  overrides = next
  for (const listener of listeners) listener()
}

/** Calls `listener` whenever the keys change; returns a function that stops. */
export function onKeysChanged(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Every command's keys as chords, for matching key presses. */
export function bindings(): {
  id: CommandId
  keys: string
  chord: ReturnType<typeof parseChord>
}[] {
  return Object.keys(COMMANDS).flatMap((id) =>
    isCommandId(id) ? keysOf(id).map((keys) => ({ id, keys, chord: parseChord(keys) })) : [],
  )
}

function sameChord(a: string, b: string): boolean {
  const [x, y] = [parseChord(a), parseChord(b)]
  return (
    x.key === y.key &&
    x.mod === y.mod &&
    x.ctrl === y.ctrl &&
    x.alt === y.alt &&
    x.shift === y.shift
  )
}

/** The other command `keys` already runs, if any, however its keys are written. */
export function boundTo(keys: string, except: CommandId): CommandId | undefined {
  return bindings().find((binding) => binding.id !== except && sameChord(binding.keys, keys))?.id
}

/**
 * The overrides with `id` run by `keys` (none for an empty list). A command that had any of
 * them loses them, so one press never runs two commands; keys equal to a command's own are
 * no override.
 */
export function rebind(id: CommandId, keys: readonly string[]): KeyOverrides {
  const next: KeyOverrides = { ...overrides, [id]: keys }
  for (const each of keys) {
    const other = boundTo(each, id)
    if (other) next[other] = keysOf(other).filter((own) => !sameChord(own, each))
  }
  for (const [other, chosen] of Object.entries(next)) {
    if (!isCommandId(other)) continue
    const own = COMMANDS[other].keys
    if (chosen.length === own.length && chosen.every((each, at) => each === own[at]))
      delete next[other]
  }
  return next
}

/** Keeps only overrides that name a command and parse as chords; a file edited by hand may not. */
export function readOverrides(value: unknown): KeyOverrides {
  if (typeof value !== 'object' || value === null) return {}
  const read: KeyOverrides = {}
  for (const [id, keys] of Object.entries(value)) {
    // Show Tasks was once `showBoard`; a key the user chose for it carries over.
    const named = id === 'showBoard' ? 'showTasks' : id
    if (!isCommandId(named) || !Array.isArray(keys)) continue
    const valid = keys.filter((each): each is string => {
      if (typeof each !== 'string') return false
      try {
        parseChord(each)
        return true
      } catch {
        return false
      }
    })
    read[named] = valid
  }
  return read
}
