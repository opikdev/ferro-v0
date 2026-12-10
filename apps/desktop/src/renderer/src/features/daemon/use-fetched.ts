import { useEffect, useEffectEvent, useRef, useState } from 'react'

/** Waiting first gathers a burst of changes, which each move `version`, into one fetch. */
const REFETCH_DELAY_MS = 300

export type Fetched<T> =
  | { state: 'loading' }
  | { state: 'ready'; value: T }
  | { state: 'failed'; message: string }

/**
 * What `load` fetches for `key`, fetched again whenever `version` moves. The last value stays up
 * while the next one loads, so views don't flicker as an agent works. A `null` key fetches
 * nothing.
 */
export function useFetched<T>(
  key: string | null,
  load: () => Promise<T>,
  version: number,
): Fetched<T> {
  // Takes the version so each one the agent moves to is a new fetch.
  const fetch = useEffectEvent((_version: number) => load())
  const [result, setResult] = useState<{ key: string | null; fetched: Fetched<T> }>({
    key: null,
    fetched: { state: 'loading' },
  })
  const shownKey = useRef<string | null>(null)

  useEffect(() => {
    if (key === null) return
    let current = true
    const run = async () => {
      let fetched: Fetched<T>
      try {
        fetched = { state: 'ready', value: await fetch(version) }
      } catch (error) {
        fetched = {
          state: 'failed',
          message: error instanceof Error ? error.message : String(error),
        }
      }
      if (!current) return
      shownKey.current = key
      setResult({ key, fetched })
    }
    // A new key loads at once; the same key again is the agent at work, so it waits.
    const delay = shownKey.current === key ? REFETCH_DELAY_MS : 0
    const timer = setTimeout(() => void run(), delay)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [key, version])

  return result.key === key ? result.fetched : { state: 'loading' }
}
