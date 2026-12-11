import type { ThreadId } from '@ferro/protocol'
import { useEffect, useState } from 'react'

import { useThreads } from '@/features/threads/store'

/** While the agent streams, the worktree is read again at most this often. */
const SETTLE_MS = 1500

/**
 * A number that moves when the thread's worktree may have changed: as the agent works, at most
 * every `SETTLE_MS`, and when the window comes back to the front, since the user may have edited
 * files elsewhere.
 */
export function useWorktreeVersion(thread: ThreadId): number {
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const bump = () => {
      timer = undefined
      setVersion((current) => current + 1)
    }
    const stop = useThreads.subscribe((state, previous) => {
      if (state.transcripts[thread]?.seq !== previous.transcripts[thread]?.seq) {
        timer ??= setTimeout(bump, SETTLE_MS)
      }
    })
    window.addEventListener('focus', bump)
    return () => {
      stop()
      clearTimeout(timer)
      window.removeEventListener('focus', bump)
    }
  }, [thread])
  return version
}
