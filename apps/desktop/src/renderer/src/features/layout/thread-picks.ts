import type { Project, Task, Thread, ThreadId } from '@ferro/protocol'

import { ranked } from '@/features/palette/rank'
import { type Group, GROUPS, groupOf } from '@/features/sidebar/order'
import { projectOf } from '@/features/threads/store'

/** Before the user types, Recent shows only the latest few. */
const RECENT_SHOWN = 8
/** The most rows the picker lists; past that, typing narrows it down. */
const MOST_SHOWN = 50

export interface PickGroup {
  group: Group
  label: string
  threads: Thread[]
}

export interface Picks {
  groups: PickGroup[]
  /** Some matches weren't listed. */
  more: boolean
}

interface Sources {
  threads: readonly Thread[]
  projects: readonly Project[]
  tasks: readonly Task[]
  seen: Readonly<Partial<Record<ThreadId, number>>>
}

/**
 * The threads the empty tab offers, in the sidebar's groups: what needs the user, what is working,
 * then the rest by when the user last saw or changed them. Typing ranks by title and project.
 */
export function threadPicks(query: string, sources: Sources): Picks {
  const { threads, projects, tasks, seen } = sources
  const recency = (thread: Thread) => Math.max(seen[thread.id] ?? 0, thread.updatedAt)
  const label = (thread: Thread) =>
    `${thread.title} ${projectOf(projects, thread.project)?.name ?? ''}`
  const typed = query.trim() !== ''
  const latest = threads.toSorted((a, b) => recency(b) - recency(a))
  const matches = typed ? ranked(query, latest, label) : latest

  let room = MOST_SHOWN
  let more = false
  const groups = GROUPS.flatMap(({ id, label: name }) => {
    const inGroup = matches.filter((thread) => groupOf(thread, tasks, threads) === id)
    const cap = Math.min(room, !typed && id === 'done' ? RECENT_SHOWN : room)
    if (inGroup.length > cap) more = true
    const shown = inGroup.slice(0, cap)
    room -= shown.length
    return shown.length > 0
      ? [{ group: id, label: id === 'done' ? 'Recent' : name, threads: shown }]
      : []
  })
  return { groups, more }
}
