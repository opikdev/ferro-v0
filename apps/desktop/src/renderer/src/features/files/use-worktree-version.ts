import type { Thread } from '@ferro/protocol'
import { useEffect, useState } from 'react'

import { useThreads } from '@/features/threads/store'

/** While the agent streams, the worktree is read again at most this often. */
const SETTLE_MS = 1500

/**
 * A number that moves when the thread's worktree may have changed, at most every `SETTLE_MS`: as
 * the agent works, as its files change on disk, whoever changes them, and when the window comes
 * back to the front.
 */
export function useWorktreeVersion(thread: Thread): number {
  const [version, setVersion] = useState(0)
  const { id } = thread
  const folder = thread.worktree.path
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const bump = () => {
      timer = undefined
      setVersion((current) => current + 1)
    }
    const soon = () => {
      timer ??= setTimeout(bump, SETTLE_MS)
    }
    const stop = useThreads.subscribe((state, previous) => {
      if (state.transcripts[id]?.seq !== previous.transcripts[id]?.seq) soon()
    })
    const unwatch = window.ferro.watchFolder(folder, soon)
    window.addEventListener('focus', bump)
    return () => {
      stop()
      unwatch()
      clearTimeout(timer)
      window.removeEventListener('focus', bump)
    }
  }, [id, folder])
  return version
}
