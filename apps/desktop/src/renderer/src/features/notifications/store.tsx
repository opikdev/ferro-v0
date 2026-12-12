import type { Answer, BudgetWarned, Notice, Thread, ThreadId, ThreadState } from '@ferro/protocol'
import { create } from 'zustand'

import { type ToastAction, toast } from '@/components/ui/toast'
import { useLayout, visibleThreads } from '@/features/layout/store'
import { openSettings } from '@/features/settings/store'
import { openThread, useThreads } from '@/features/threads/store'

import {
  attention,
  budgetNote,
  DEFAULT_PREFS,
  type Delivery,
  isMuted,
  MUTE_MS,
  type Note,
  type NoteKind,
  type NotePrefs,
  noteFor,
  type Tone,
} from '../../../../shared/notes'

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
  { kind: 'budget', title: 'Budget', detail: 'Spend passed the warning share, or a cap' },
  {
    kind: 'finished',
    title: 'A thread finished',
    detail: 'A turn ended, or a pull request merged',
  },
]

/** The user's choices, kept by main, which shows banners even while no window is open. */
export const useNotePrefs = create<NotePrefs>()(() => DEFAULT_PREFS)

function savePrefs(prefs: NotePrefs): void {
  useNotePrefs.setState(prefs)
  window.ferro.notePrefs
    .set(prefs)
    .catch((error: unknown) => console.error('could not save the notification settings:', error))
}

export function setDelivery(kind: NoteKind, delivery: Delivery): void {
  const prefs = useNotePrefs.getState()
  savePrefs({ ...prefs, delivery: { ...prefs.delivery, [kind]: delivery } })
}

/** Mutes every banner, sound and note for an hour, from now. */
export function muteForAnHour(): void {
  savePrefs({ ...useNotePrefs.getState(), mutedUntil: Date.now() + MUTE_MS })
}

export function unmute(): void {
  savePrefs({ ...useNotePrefs.getState(), mutedUntil: null })
}

export function setTone(tone: Tone): void {
  savePrefs({ ...useNotePrefs.getState(), tone })
  playTone(tone)
}

export function playTone(tone: Tone): void {
  window.ferro.notePrefs
    .play(tone)
    .catch((error: unknown) => console.error(`could not play ${tone}:`, error))
}

/** One toast per thread, so a newer note about it replaces the last. */
function toastId(thread: ThreadId): string {
  return `thread:${thread}`
}

function answer(thread: ThreadId, request: string, given: Answer): void {
  window.ferro
    .request('request.answer', { thread, request, answer: given })
    .catch((error: unknown) => {
      toast.add({
        type: 'error',
        title: "Couldn't answer",
        description: error instanceof Error ? error.message : String(error),
      })
    })
}

/** What the toast lets the user do without opening the thread: the simple answers, then Open. */
function actionsFor(thread: Thread, note: Note): ToastAction[] {
  const open: ToastAction = { label: 'Open', run: () => openThread(thread.id) }
  const { asks } = thread
  if (note.kind !== 'asks' || !asks) return [{ ...open, primary: true }]
  if (asks.type === 'approval' && asks.request !== '') {
    return [
      {
        label: 'Allow once',
        primary: true,
        run: () => answer(thread.id, asks.request, { type: 'allow' }),
      },
      { label: 'Deny', run: () => answer(thread.id, asks.request, { type: 'deny' }) },
      open,
    ]
  }
  if (asks.type === 'question' && asks.request !== '' && asks.choices.length > 0) {
    return [
      ...asks.choices.map((choice) => ({
        label: choice,
        run: () => answer(thread.id, asks.request, { type: 'answers', answers: [[choice]] }),
      })),
      open,
    ]
  }
  return [{ ...open, primary: true }]
}

/** The toast's text: what's asked in the agent's words, with the exact command when there is one. */
function describe(thread: Thread, note: Note) {
  const { asks } = thread
  if (note.kind !== 'asks' || !asks) return note.text
  if (asks.type === 'approval')
    return (
      <>
        {asks.summary}
        {asks.detail && (
          <code className="mt-1 block truncate font-mono text-[11.5px] text-foreground">
            {asks.detail}
          </code>
        )}
      </>
    )
  if (asks.type === 'question' && asks.prompts.length === 1) return asks.prompts[0]
  return note.text
}

function showToast(thread: Thread, note: Note): void {
  const urgent = attention(note.kind)
  toast.add({
    id: toastId(thread.id),
    type: urgent ? 'attention' : 'progress',
    title: thread.title,
    description: describe(thread, note),
    timeout: urgent ? 0 : FINISHED_MS,
    priority: urgent ? 'high' : 'low',
    data: { actions: actionsFor(thread, note) },
  })
}

function showBudgetToast(warned: BudgetWarned): void {
  const thread = useThreads.getState().threads.find((each) => each.id === warned.thread)
  const note = budgetNote(warned, thread?.title)
  toast.add({
    id: `budget:${warned.thread ?? 'today'}`,
    type: 'attention',
    title: note.title,
    description: note.text,
    timeout: 0,
    priority: 'high',
    data: { actions: [{ label: 'Budgets', primary: true, run: () => openSettings('budgets') }] },
  })
}

/** Opens the thread a notification click opened before this window was there. */
async function openTaken(open: (thread: ThreadId) => void): Promise<void> {
  const thread = await window.ferro.takeOpenedThread()
  if (thread !== null) open(thread)
}

/** Whether a note of `kind` shows in the window: the user looks at Ferro and didn't turn it off. */
function inWindow(kind: NoteKind): boolean {
  const prefs = useNotePrefs.getState()
  return document.hasFocus() && prefs.delivery[kind] !== 'off' && !isMuted(prefs)
}

/**
 * Shows a toast when a thread needs the user or is done while they look at another one. Main
 * shows banners while Ferro is in the background and keeps the Dock badge.
 */
export function startNotifications(): () => void {
  window.ferro.notePrefs
    .get()
    .then((prefs) => useNotePrefs.setState(prefs))
    .catch((error: unknown) => console.error('could not read the notification settings:', error))
  const stopPrefs = window.ferro.notePrefs.onChange((prefs) => useNotePrefs.setState(prefs))

  const states = new Map<ThreadId, ThreadState>()
  const remember = (threads: readonly Thread[]) => {
    for (const thread of threads) if (!states.has(thread.id)) states.set(thread.id, thread.state)
  }
  remember(useThreads.getState().threads)

  const stopNotices = window.ferro.onNotice((notice: Notice) => {
    if (notice.method === 'budget.warned') {
      if (inWindow('budget')) showBudgetToast(notice.params)
      return
    }
    if (notice.method !== 'thread.updated') return
    const thread = notice.params
    const note = noteFor(states.get(thread.id), thread)
    states.set(thread.id, thread.state)
    if (!note || !inWindow(note.kind)) return
    if (!visibleThreads(useLayout.getState()).includes(thread.id)) showToast(thread, note)
  })
  // A click can come before the threads have loaded, in a window it just opened.
  let pending: ThreadId | null = null
  const open = (thread: ThreadId) => {
    pending = null
    if (useThreads.getState().threads.some((each) => each.id === thread)) openThread(thread)
    else pending = thread
  }
  const stopOpened = window.ferro.onNotificationOpened(open)
  openTaken(open).catch((error: unknown) =>
    console.error('could not read the opened thread:', error),
  )

  const stopShown = useThreads.subscribe(({ threads }) => {
    remember(threads)
    if (pending !== null && threads.some((each) => each.id === pending)) open(pending)
    for (const shown of visibleThreads(useLayout.getState())) toast.close(toastId(shown))
  })

  return () => {
    stopPrefs()
    stopNotices()
    stopOpened()
    stopShown()
  }
}
