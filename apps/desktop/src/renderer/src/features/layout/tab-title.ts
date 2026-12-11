import type { Thread, ThreadId } from '@ferro/protocol'

import { KIND_INFO } from './kinds'
import { boundThread, isDraft, type Tab } from './tabs'

/** Long thread titles stop here in a tab; the tooltip has the rest. */
const TITLE_CHARS = 22

export type TabMark = 'needsYou' | 'working' | null

export interface TabTitle {
  label: string
  /** Says what the tab is for, with the whole thread title. */
  hint: string
  mark: TabMark
  /** Drawn quieter: a thread that is gone. */
  muted: boolean
}

interface Context {
  threads: readonly Thread[]
  /** The thread companion tabs follow. */
  anchor: ThreadId | null
  /** Before the first list arrives, a missing thread may just not be here yet. */
  loaded: boolean
  /** More than one thread is open in tabs, so a companion says which it follows. */
  several?: boolean
}

export function shorten(title: string): string {
  const line = title.split('\n')[0]?.trim() ?? ''
  return line.length > TITLE_CHARS ? `${line.slice(0, TITLE_CHARS).trimEnd()}…` : line
}

/**
 * What a tab says: its thread's title, or its kind, and both for a companion pinned elsewhere
 * or one beside more than one thread.
 */
export function tabTitle(
  tab: Tab,
  { threads, anchor, loaded, several = false }: Context,
): TabTitle {
  const find = (id: ThreadId) => threads.find((thread) => thread.id === id)
  if (tab.kind === null) return { label: 'New tab', hint: 'New tab', mark: null, muted: false }
  if (isDraft(tab)) return { label: 'New thread', hint: 'New thread', mark: null, muted: false }

  const kind = KIND_INFO[tab.kind].label
  const bound = boundThread(tab)
  if (bound !== undefined) {
    const thread = find(bound)
    if (!thread) {
      const label = loaded ? 'Thread gone' : 'Loading…'
      return { label, hint: label, mark: null, muted: true }
    }
    return {
      label: shorten(thread.title),
      hint: `${kind} · ${thread.title}`,
      mark: markOf(thread),
      muted: false,
    }
  }

  const pinned = tab.ref !== null && tab.ref !== 'follow' ? tab.ref.thread : null
  const thread = find(pinned ?? anchor ?? '')
  const hint = thread ? `${kind} · ${thread.title}` : kind
  if (thread && ((pinned !== null && pinned !== anchor) || several))
    return { label: `${kind} · ${shorten(thread.title)}`, hint, mark: null, muted: false }
  return { label: kind, hint, mark: null, muted: false }
}

function markOf(thread: Thread): TabMark {
  if (thread.state === 'needsYou') return 'needsYou'
  if (thread.state === 'running') return 'working'
  return null
}
