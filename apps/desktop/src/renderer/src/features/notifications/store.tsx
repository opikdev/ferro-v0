import type { Notice, Thread, ThreadId, ThreadState } from '@ferro/protocol'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { toast } from '@/components/ui/toast'
import { shownThreads } from '@/features/layout/layout'
import { useLayout } from '@/features/layout/store'
import { openThread, useThreads } from '@/features/threads/store'

import { attention, type Note, type NoteKind, noteFor } from './notes'

const STORAGE_KEY = 'ferro.notifications'
/** How long a thread that only finished stays up; one that needs you stays until it's seen. */
const FINISHED_MS = 7000

export const NOTE_KINDS: readonly { kind: NoteKind; title: string; detail: string }[] = [
  {
    kind: 'asks',
    title: 'An agent asks or needs approval',
    detail: 'A question or a permission waits for you',
  },
  { kind: 'ready', title: 'Ready to ship or merge', detail: 'Checks and review passed' },
  { kind: 'stopped', title: 'A thread stopped', detail: 'Out of fix rounds, or an error' },
  { kind: 'budget', title: 'Budget reached', detail: "Work paused for today's budget" },
  {
    kind: 'finished',
    title: 'A thread finished',
    detail: 'A turn ended, or a pull request merged',
  },
]

interface Prefs {
  enabled: Record<NoteKind, boolean>
}

export const usePrefs = create<Prefs>()(
  persist(
    (): Prefs => ({
      enabled: { asks: true, ready: true, stopped: true, budget: true, finished: false },
    }),
    { name: STORAGE_KEY },
  ),
)

export function setEnabled(kind: NoteKind, on: boolean): void {
  usePrefs.setState((state) => ({ enabled: { ...state.enabled, [kind]: on } }))
}

/** One toast per thread, so a newer note about it replaces the last. */
function toastId(thread: ThreadId): string {
  return `thread:${thread}`
}

function showToast(thread: Thread, note: Note): void {
  const id = toastId(thread.id)
  const urgent = attention(note.kind)
  toast.add({
    id,
    type: urgent ? 'attention' : 'progress',
    title: thread.title,
    description: note.text,
    timeout: urgent ? 0 : FINISHED_MS,
    priority: urgent ? 'high' : 'low',
    actionProps: {
      children: 'Open',
      onClick: () => {
        toast.close(id)
        openThread(thread.id)
      },
    },
  })
}

/**
 * Tells the user when a thread needs them or is done: a toast when the window has focus and they
 * look at another thread, a system notification when it doesn't. The Dock badge counts the
 * threads waiting.
 */
export function startNotifications(): () => void {
  const states = new Map<ThreadId, ThreadState>()
  const remember = (threads: readonly Thread[]) => {
    for (const thread of threads) if (!states.has(thread.id)) states.set(thread.id, thread.state)
  }
  remember(useThreads.getState().threads)

  const stopNotices = window.ferro.onNotice((notice: Notice) => {
    if (notice.method !== 'thread.updated') return
    const thread = notice.params
    const note = noteFor(states.get(thread.id), thread)
    states.set(thread.id, thread.state)
    if (note && usePrefs.getState().enabled[note.kind]) deliver(thread, note)
  })
  const stopOpened = window.ferro.onNotificationOpened((thread) => {
    if (useThreads.getState().threads.some((each) => each.id === thread)) openThread(thread)
  })

  let waiting = -1
  const stopBadge = useThreads.subscribe(({ threads }) => {
    remember(threads)
    const count = threads.filter((thread) => thread.state === 'needsYou').length
    if (count !== waiting) {
      waiting = count
      void window.ferro.setBadge(count)
    }
    for (const shown of shownThreads(useLayout.getState())) toast.close(toastId(shown))
  })

  return () => {
    stopNotices()
    stopOpened()
    stopBadge()
  }
}

function deliver(thread: Thread, note: Note): void {
  if (!document.hasFocus()) {
    void window.ferro.notify({ thread: thread.id, title: thread.title, body: note.text })
    return
  }
  if (!shownThreads(useLayout.getState()).includes(thread.id)) {
    showToast(thread, note)
  }
}
