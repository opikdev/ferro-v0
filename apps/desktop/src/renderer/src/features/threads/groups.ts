import type { Thread, ThreadState } from '@ferro/protocol'

export type Group = 'needsYou' | 'working' | 'done'

export const GROUPS: readonly { id: Group; label: string }[] = [
  { id: 'needsYou', label: 'Needs you' },
  { id: 'working', label: 'Working' },
  { id: 'done', label: 'Done' },
]

/** A failed thread waits on the user as much as a question does. */
export function groupOf(state: ThreadState): Group {
  switch (state) {
    case 'needsYou':
    case 'failed':
      return 'needsYou'
    case 'running':
      return 'working'
    case 'idle':
      return 'done'
  }
}

/** Threads by group, most recently updated first. */
export function grouped(
  threads: readonly Thread[],
  groupFor: (thread: Thread) => Group = (thread) => groupOf(thread.state),
): Record<Group, Thread[]> {
  const groups: Record<Group, Thread[]> = { needsYou: [], working: [], done: [] }
  const recentFirst = threads.toSorted((a, b) => b.updatedAt - a.updatedAt)
  for (const thread of recentFirst) groups[groupFor(thread)].push(thread)
  return groups
}
