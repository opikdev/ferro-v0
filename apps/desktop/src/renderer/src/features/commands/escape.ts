import { useEffect, useEffectEvent } from 'react'

/** What Esc closes, the latest first: a dictation, a view, a panel. */
const stack: (() => void)[] = []

/** Popups handle their own Esc; one pressed inside them is not ours. */
const POPUP = '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]'

/** Puts `close` on top of the stack; returns a function that takes it off wherever it is. */
export function pushEscape(close: () => void): () => void {
  // Its own entry, so pushing the same function twice takes two places.
  const entry = () => close()
  stack.push(entry)
  return () => {
    const index = stack.lastIndexOf(entry)
    if (index !== -1) stack.splice(index, 1)
  }
}

/** Lets Esc close what the caller shows, while `enabled`. */
export function useEscape(close: () => void, enabled = true): void {
  const onEscape = useEffectEvent(close)
  useEffect(() => (enabled ? pushEscape(() => onEscape()) : undefined), [enabled])
}

/** Runs the latest close for an Esc nothing else took; `true` when it did. */
export function handleEscape(
  event: Pick<KeyboardEvent, 'key' | 'defaultPrevented' | 'target'>,
): boolean {
  if (event.key !== 'Escape' || event.defaultPrevented) return false
  if (event.target instanceof Element && event.target.closest(POPUP)) return false
  const close = stack.at(-1)
  if (!close) return false
  close()
  return true
}

function onKeyDown(event: KeyboardEvent): void {
  if (handleEscape(event)) event.preventDefault()
}

export function startEscape(): () => void {
  window.addEventListener('keydown', onKeyDown)
  return () => window.removeEventListener('keydown', onKeyDown)
}
