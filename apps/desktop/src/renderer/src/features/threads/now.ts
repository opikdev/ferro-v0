import { useSyncExternalStore } from 'react'

/** Often enough that "5m ago" never lags by more than half a minute. */
const RELATIVE_TICK_MS = 30_000
/** A running clock counts in seconds. */
const CLOCK_TICK_MS = 1000

/** One timer per interval however many readers, paused while the window is hidden. */
function ticker(interval: number): () => number {
  let now = Date.now()
  const listeners = new Set<() => void>()
  let timer: ReturnType<typeof setInterval> | undefined

  const tick = () => {
    // A hidden window has nobody to read the times; it catches up when shown.
    if (document.hidden) return
    now = Date.now()
    for (const listener of listeners) listener()
  }

  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    if (listeners.size === 1) {
      now = Date.now()
      timer = setInterval(tick, interval)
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

  return () => useSyncExternalStore(subscribe, () => now)
}

/** The time, shared by every relative time on screen so they all move together. */
export const useNow = ticker(RELATIVE_TICK_MS)

/** The time each second, for clocks that count up while something runs. */
export const useClock = ticker(CLOCK_TICK_MS)
