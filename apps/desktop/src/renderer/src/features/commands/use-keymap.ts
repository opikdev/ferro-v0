import { useSyncExternalStore } from 'react'

import { COMMANDS, type CommandId } from '../../../../shared/commands'
import {
  type KeyOverrides,
  keyOverrides,
  onKeysChanged,
  readOverrides,
  setKeyOverrides,
} from '../../../../shared/keymap'

/** The keys the user chose, kept current as they rebind them. */
export function useKeyOverrides(): KeyOverrides {
  return useSyncExternalStore(onKeysChanged, keyOverrides)
}

/** The keys that run `id`, kept current as the user rebinds them. */
export function useKeys(id: CommandId): readonly string[] {
  return useKeyOverrides()[id] ?? COMMANDS[id].keys
}

/**
 * Like `useKeys`, for a view that shows the keys of several commands. A new function for each
 * change, so a memoized view sees that the keys changed.
 */
export function useKeymap(): (id: CommandId) => readonly string[] {
  const overrides = useKeyOverrides()
  return (id) => overrides[id] ?? COMMANDS[id].keys
}

/** Loads the user's keys from main and follows changes to them; returns a function that stops. */
export function syncKeymap(): () => void {
  void window.ferro.keybindings.get().then(setOverridesFromMain)
  return window.ferro.keybindings.onChange(setOverridesFromMain)
}

function setOverridesFromMain(next: unknown): void {
  setKeyOverrides(readOverrides(next))
}
