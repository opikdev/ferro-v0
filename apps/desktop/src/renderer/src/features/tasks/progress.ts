import type { Ask, Gate, Task, Thread } from '@ferro/protocol'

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

/** The task that stands for a goal thread: its children are the goal's plan. */
export function goalTaskOf(goal: Thread, tasks: readonly Task[]): Task | undefined {
  return tasks.find((task) => task.thread === goal.id)
}

export function piecesOf(
  goal: Thread,
  tasks: readonly Task[],
  threads: readonly Thread[],
): Piece[] {
  const parent = goalTaskOf(goal, tasks)
  if (!parent) return []
  return tasks
    .filter((task) => task.parent === parent.id)
    .toSorted((a, b) => a.rank - b.rank)
    .map((task) => ({
      task,
      thread: threads.find((thread) => thread.id === task.thread),
    }))
}

/** The first open task `task` waits for, if any. */
export function blockerOf(task: Task, tasks: readonly Task[]): Task | undefined {
  return tasks.find((each) => task.blockedBy.includes(each.id) && !isClosed(each))
}

export function isClosed(task: Task): boolean {
  return task.status === 'done' || task.status === 'canceled'
}

export function pieceStatus(piece: Piece, tasks: readonly Task[]): Status {
  const { task, thread } = piece
  switch (task.status) {
    case 'triage':
      return { column: 'drafts', text: 'Proposed by the Planner' }
    case 'backlog':
      return { column: 'drafts', text: 'In the backlog' }
    case 'todo': {
      const blocker = blockerOf(task, tasks)
      if (blocker) return { column: 'drafts', text: `Waits for ${blocker.title}` }
      return {
        column: 'drafts',
        text: task.delegate === 'you' ? 'Yours to do' : 'Starts when a slot frees up',
      }
    }
    case 'started':
      return thread ? threadStatus(thread) : { column: 'working', text: 'Starting' }
    case 'done':
      return thread ? threadStatus(thread) : { column: 'done', text: 'Done' }
    case 'canceled':
      return { column: 'done', text: 'Canceled' }
  }
}

/** What a thread is doing, in the words of its line when it has one. */
export function threadStatus(thread: Thread): Status {
  const { line } = thread
  switch (thread.state) {
    case 'running':
      return { column: 'working', text: line ? STAGE_NAMES[line.stage] : 'Working' }
    case 'failed':
    case 'needsYou':
      return { column: 'needsYou', text: needOf(thread).label }
    case 'idle':
      // Done needs no word for itself; only an outcome worth reading, such as a merge.
      if (line?.stage === 'done') {
        return { column: 'done', text: line.pr ? `Merged #${line.pr.number}` : 'Merged' }
      }
      if (line?.pr) return { column: 'working', text: `PR #${line.pr.number} · CI` }
      return { column: 'done', text: '' }
  }
}

/** Each kind of need has its own hue, so a glance down the list tells them apart. */
export type NeedTone =
  | 'neutral'
  | 'attention'
  | 'info'
  | 'review'
  | 'progress'
  | 'merged'
  | 'stopped'
  | 'destructive'

export interface Need {
  label: string
  tone: NeedTone
}

/**
 * What a waiting thread needs from the user, in a word or two. The details are in the thread;
 * the list only has to say which kind of answer it wants.
 */
export function needOf(thread: Thread): Need {
  if (thread.state === 'failed') return { label: 'Error', tone: 'destructive' }
  if (thread.asks) return askNeed(thread.asks)
  return gateNeed(thread.line?.gate ?? null)
}

function askNeed(ask: Ask): Need {
  switch (ask.type) {
    case 'approval':
      return { label: 'Approval', tone: 'attention' }
    case 'question':
      return {
        label: ask.prompts.length > 1 ? `${ask.prompts.length} questions` : 'Question',
        tone: 'info',
      }
    case 'planReview':
      return { label: 'Plan review', tone: 'review' }
  }
}

function gateNeed(gate: Gate | null): Need {
  switch (gate?.type) {
    case 'ship':
      return { label: 'Ready to ship', tone: 'progress' }
    case 'merge':
      return { label: 'Ready to merge', tone: 'merged' }
    case 'stuck':
      return { label: 'Stopped', tone: 'stopped' }
    case undefined:
      return { label: 'Reply', tone: 'neutral' }
  }
}

/** What a goal in Needs you waits for: tasks to approve, or tasks that wait themselves. */
export function goalNeed(pieces: readonly Piece[], tasks: readonly Task[]): Need {
  const drafts = pieces.filter((piece) => piece.task.status === 'triage').length
  const waiting = pieces.filter((piece) => pieceStatus(piece, tasks).column === 'needsYou').length
  if (waiting > 0) {
    return { label: `${waiting} ${waiting === 1 ? 'task' : 'tasks'} waiting`, tone: 'neutral' }
  }
  return drafts > 0
    ? { label: 'Tasks to approve', tone: 'attention' }
    : { label: 'Reply', tone: 'neutral' }
}

/** A goal's one-line progress, such as "4 tasks · 1 needs you". */
export function goalSummary(pieces: readonly Piece[], tasks: readonly Task[]): Status {
  const columns = pieces.map((piece) => pieceStatus(piece, tasks).column)
  const count = (column: Column) => columns.filter((each) => each === column).length
  const total = `${pieces.length} ${pieces.length === 1 ? 'task' : 'tasks'}`
  const waiting = count('needsYou')
  const drafts = pieces.filter((piece) => piece.task.status === 'triage').length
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
