import type { Gate, Task, Thread } from '@ferro/protocol'

import { STAGE_NAMES } from '@/features/line/workflows'

/** Where a piece of work sits, as the Board's columns and the goal's list show it. */
export type Column = 'drafts' | 'working' | 'needsYou' | 'done'

export const COLUMNS: readonly { id: Column; label: string }[] = [
  { id: 'drafts', label: 'Drafts' },
  { id: 'working', label: 'Working' },
  { id: 'needsYou', label: 'Needs you' },
  { id: 'done', label: 'Done' },
]

/** A goal's task, with its thread once it has started. */
export interface Piece {
  task: Task
  thread: Thread | undefined
}

export interface Status {
  column: Column
  text: string
}

export function piecesOf(
  goal: Thread,
  tasks: readonly Task[],
  threads: readonly Thread[],
): Piece[] {
  return tasks
    .filter((task) => task.goal === goal.id)
    .map((task) => ({
      task,
      thread: threads.find((thread) => thread.id === task.thread),
    }))
}

export function pieceStatus(piece: Piece, tasks: readonly Task[]): Status {
  const { task, thread } = piece
  switch (task.state) {
    case 'draft':
      return { column: 'drafts', text: 'Proposed by the Planner' }
    case 'approved': {
      const blocker = tasks.find(
        (each) => task.blockedBy.includes(each.id) && each.state !== 'started',
      )
      return {
        column: 'drafts',
        text: blocker ? `Waits for ${blocker.title}` : 'Starts when a slot frees up',
      }
    }
    case 'started':
      return thread ? threadStatus(thread) : { column: 'working', text: 'Starting' }
  }
}

/** What a thread is doing, in the words of its line when it has one. */
export function threadStatus(thread: Thread): Status {
  const { line } = thread
  switch (thread.state) {
    case 'running':
      return { column: 'working', text: line ? STAGE_NAMES[line.stage] : 'Working' }
    case 'failed':
      return { column: 'needsYou', text: 'Stopped with an error' }
    case 'needsYou':
      return { column: 'needsYou', text: gateText(line?.gate ?? null) }
    case 'idle':
      // Done needs no word for itself; only an outcome worth reading, such as a merge.
      if (line?.stage === 'done') {
        return { column: 'done', text: line.pr ? `Merged #${line.pr.number}` : 'Merged' }
      }
      if (line?.pr) return { column: 'working', text: `PR #${line.pr.number} · CI` }
      return { column: 'done', text: '' }
  }
}

function gateText(gate: Gate | null): string {
  switch (gate?.type) {
    case 'ship':
      return 'Ready to ship'
    case 'merge':
      return 'Ready to merge'
    case 'stuck':
      return 'Stopped'
    case undefined:
      return 'Waiting for you'
  }
}

/** A goal's one-line progress, such as "4 tasks · 1 needs you". */
export function goalSummary(pieces: readonly Piece[], tasks: readonly Task[]): Status {
  const columns = pieces.map((piece) => pieceStatus(piece, tasks).column)
  const count = (column: Column) => columns.filter((each) => each === column).length
  const total = `${pieces.length} ${pieces.length === 1 ? 'task' : 'tasks'}`
  const waiting = count('needsYou')
  const drafts = pieces.filter((piece) => piece.task.state === 'draft').length
  if (waiting > 0)
    return {
      column: 'needsYou',
      text: `${total} · ${waiting} ${waiting === 1 ? 'needs' : 'need'} you`,
    }
  if (drafts > 0) return { column: 'needsYou', text: `${total} · ${drafts} to approve` }
  if (count('working') > 0 || count('drafts') > 0) {
    return { column: 'working', text: `${total} · ${count('done')} done` }
  }
  return { column: 'done', text: pieces.length > 0 ? `${total} · all done` : 'No tasks yet' }
}
