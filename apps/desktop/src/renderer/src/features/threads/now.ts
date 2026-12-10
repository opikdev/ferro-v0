import { useSyncExternalStore } from 'react'

/** Often enough that "5m ago" never lags by more than half a minute. */
const TICK_MS = 30_000

let now = Date.now()
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | undefined

function tick(): void {
  // A hidden window has nobody to read the times; it catches up when shown.
  if (document.hidden) return
  now = Date.now()
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (listeners.size === 1) {
    timer = setInterval(tick, TICK_MS)
    document.addEventListener('visibilitychange', tick)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }
}

/** The time, shared by every relative time on screen so they all move together. */
export function useNow(): number {
  return useSyncExternalStore(subscribe, () => now)
}
