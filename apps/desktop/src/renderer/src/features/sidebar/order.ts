import type { ProjectId, Provider, Task, Thread } from '@ferro/protocol'

import { goalSummary, piecesOf, threadStatus } from '@/features/tasks/progress'

export type Group = 'needsYou' | 'working' | 'done'

/** Live groups scroll; Done is docked at the foot of the list. */
export const GROUPS: readonly { id: Group; label: string }[] = [
  { id: 'needsYou', label: 'Needs you' },
  { id: 'working', label: 'Working' },
  { id: 'done', label: 'Done' },
]

export interface Filter {
  hiddenProjects: readonly ProjectId[]
  hiddenProviders: readonly Provider[]
}

export function isFiltered(filter: Filter): boolean {
  return filter.hiddenProjects.length > 0 || filter.hiddenProviders.length > 0
}

export function passes(thread: Thread, filter: Filter): boolean {
  return (
    !filter.hiddenProjects.includes(thread.project) &&
    !filter.hiddenProviders.includes(thread.provider)
  )
}

/** The same column the Board shows; drafts aren't a sidebar group yet, so they count as working. */
export function groupOf(thread: Thread, tasks: readonly Task[], threads: readonly Thread[]): Group {
  if (thread.kind === 'goal' && thread.state === 'idle') {
    return fromColumn(goalSummary(piecesOf(thread, tasks, threads), tasks).column)
  }
  return fromColumn(threadStatus(thread).column)
}

function fromColumn(column: ReturnType<typeof threadStatus>['column']): Group {
  return column === 'drafts' ? 'working' : column
}

/**
 * Top-level threads (a goal's task threads sit under it) by group. Pins come first, earliest
 * pinned on top. Working threads keep the order they started in, since running bumps their
 * `updatedAt` all the time; the others put the latest change first.
 */
export function grouped(
  threads: readonly Thread[],
  tasks: readonly Task[],
  filter: Filter,
): Record<Group, Thread[]> {
  const groups: Record<Group, Thread[]> = { needsYou: [], working: [], done: [] }
  for (const thread of threads) {
    if (thread.goal !== null || !passes(thread, filter)) continue
    groups[groupOf(thread, tasks, threads)].push(thread)
  }
  for (const [group, list] of Object.entries(groups)) {
    const recency = group === 'working' ? 'createdAt' : 'updatedAt'
    list.sort(
      (a, b) => (a.pinnedAt ?? Infinity) - (b.pinnedAt ?? Infinity) || b[recency] - a[recency],
    )
  }
  return groups
}

/** Keeps `previous` order while frozen: kept ids stay put, new ones go at the end. */
export function frozenOrder(previous: readonly string[], next: readonly string[]): string[] {
  const live = new Set(next)
  const kept = previous.filter((id) => live.has(id))
  const known = new Set(kept)
  return [...kept, ...next.filter((id) => !known.has(id))]
}
