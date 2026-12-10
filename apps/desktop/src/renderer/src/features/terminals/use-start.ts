import type { TerminalPurpose, Thread } from '@ferro/protocol'
import { useEffect, useState } from 'react'

import { loadTerminals, openTerminal, useTerminal } from './store'

/**
 * The thread's terminal for `purpose`, started when the card first shows and there is none.
 * One that ended stays, so the card can say how it ended and offer to start it again.
 */
export function useStartedTerminal(thread: Thread, purpose: TerminalPurpose) {
  const terminal = useTerminal(thread.id, purpose)
  const [failure, setFailure] = useState<string | null>(null)
  const missing = terminal === undefined

  const start = async () => {
    setFailure(null)
    try {
      await openTerminal(thread.id, purpose)
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
    }
  }

  useEffect(() => {
    if (!missing) return
    let current = true
    const begin = async () => {
      try {
        await loadTerminals(thread.id)
        await openTerminal(thread.id, purpose)
      } catch (error) {
        if (current) setFailure(error instanceof Error ? error.message : String(error))
      }
    }
    void begin()
    return () => {
      current = false
    }
  }, [missing, thread.id, purpose])

  return { terminal, failure, start }
}
