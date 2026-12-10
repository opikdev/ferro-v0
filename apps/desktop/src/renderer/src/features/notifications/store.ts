import type { Notice, Thread, ThreadId, ThreadState } from '@ferro/protocol'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { openThread, useThreads } from '@/features/threads/store'

import { type Note, type NoteKind, noteFor } from './notes'

const STORAGE_KEY = 'ferro.notifications'
const TOAST_MS = 7000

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

export interface Toast extends Note {
  thread: ThreadId
  title: string
}

/** The one in-app note showing; a newer one takes its place. */
export const useToast = create<{ toast: Toast | null }>()(() => ({ toast: null }))

let hideTimer: ReturnType<typeof setTimeout> | undefined

export function dismissToast(): void {
  clearTimeout(hideTimer)
  useToast.setState({ toast: null })
}

function showToast(toast: Toast): void {
  clearTimeout(hideTimer)
  useToast.setState({ toast })
  hideTimer = setTimeout(dismissToast, TOAST_MS)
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
  const stopBadge = useThreads.subscribe(({ threads, current }) => {
    remember(threads)
    const count = threads.filter((thread) => thread.state === 'needsYou').length
    if (count !== waiting) {
      waiting = count
      void window.ferro.setBadge(count)
    }
    if (useToast.getState().toast?.thread === current) dismissToast()
  })

  return () => {
    stopNotices()
    stopOpened()
    stopBadge()
    dismissToast()
  }
}

function deliver(thread: Thread, note: Note): void {
  if (!document.hasFocus()) {
    void window.ferro.notify({ thread: thread.id, title: thread.title, body: note.text })
    return
  }
  if (useThreads.getState().current !== thread.id) {
    showToast({ ...note, thread: thread.id, title: thread.title })
  }
}
