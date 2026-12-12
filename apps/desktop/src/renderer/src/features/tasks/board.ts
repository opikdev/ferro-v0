import type { EditTask, Priority, Project, Task, TaskId, TaskStatus, Thread } from '@ferro/protocol'

import { goalTaskOf, isClosed } from './progress'

/** What the user can change on a task that hasn't started, as ferrod takes them. */
export type TaskFields = Omit<EditTask, 'task'>

/**
 * Where a task shows on the Board. Before it starts and once it's closed, its status says; while
 * it runs, its thread's step does, so the Board and the thread can't disagree.
 */
export type Group =
  | 'needsYou'
  | 'triage'
  | 'inProgress'
  | 'inReview'
  | 'todo'
  | 'backlog'
  | 'done'
  | 'canceled'

/** What the user acts on comes first. */
export const GROUPS: readonly { id: Group; label: string }[] = [
  { id: 'needsYou', label: 'Needs you' },
  { id: 'triage', label: 'Triage' },
  { id: 'inProgress', label: 'In progress' },
  { id: 'inReview', label: 'In review' },
  { id: 'todo', label: 'Todo' },
  { id: 'backlog', label: 'Backlog' },
  { id: 'done', label: 'Done' },
  { id: 'canceled', label: 'Canceled' },
]

/** Groups the List starts folded, as they only grow. */
export const FOLDED: ReadonlySet<Group> = new Set(['done', 'canceled'])

export const PRIORITIES: readonly { id: Priority; label: string }[] = [
  { id: 'urgent', label: 'Urgent' },
  { id: 'high', label: 'High' },
  { id: 'medium', label: 'Medium' },
  { id: 'low', label: 'Low' },
  { id: 'none', label: 'No priority' },
]

/** The statuses the user sets by hand; the rest follow the task's thread. */
export const SETTABLE: readonly { id: TaskStatus; label: string }[] = [
  { id: 'backlog', label: 'Backlog' },
  { id: 'todo', label: 'Todo' },
  { id: 'done', label: 'Done' },
  { id: 'canceled', label: 'Canceled' },
]

const KEY_LENGTH = 3

export function groupOf(task: Task, thread: Thread | undefined): Group {
  switch (task.status) {
    case 'triage':
    case 'backlog':
    case 'todo':
    case 'done':
    case 'canceled':
      return task.status
    case 'started':
      return startedGroup(thread)
  }
}

function startedGroup(thread: Thread | undefined): Group {
  // A goal's own thread is the talk with the Planner; its children carry the work.
  if (!thread || thread.kind === 'goal') return 'inProgress'
  if (thread.state === 'needsYou' || thread.state === 'failed') return 'needsYou'
  const { line } = thread
  if (line?.stage === 'done') return 'done'
  if (line?.stage === 'review' || (thread.state === 'idle' && line?.pr)) return 'inReview'
  return 'inProgress'
}

/** A task's short name, such as `FER-12`, from the first letters of its project's name. */
export function handleOf(task: Task, project: Project | undefined): string {
  const letters = (project?.name ?? '').replaceAll(/[^a-z]/gi, '').slice(0, KEY_LENGTH)
  return `${letters.toUpperCase() || 'T'}-${task.number}`
}

const PRIORITY_RANK: Record<Priority, number> = { urgent: 0, high: 1, medium: 2, low: 3, none: 4 }

/** Most urgent first, then in the order the user dragged them. */
export function byPriority(a: Task, b: Task): number {
  return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.rank - b.rank
}

export function childrenOf(task: Task, tasks: readonly Task[]): Task[] {
  return tasks.filter((each) => each.parent === task.id).toSorted(byPriority)
}

/** How far a parent has come: its done children out of those not canceled. */
export function progressOf(task: Task, tasks: readonly Task[]): { done: number; total: number } {
  const children = childrenOf(task, tasks).filter((each) => each.status !== 'canceled')
  return {
    done: children.filter((each) => each.status === 'done').length,
    total: children.length,
  }
}

/** The tasks waiting for `task`. */
export function blocksOf(task: Task, tasks: readonly Task[]): Task[] {
  return tasks.filter((each) => each.blockedBy.includes(task.id))
}

/** Whether the user may still change what the task asks; once started, it's its thread's. */
export function isEditable(task: Task): boolean {
  return task.status === 'triage' || task.status === 'backlog' || task.status === 'todo'
}

/** Tasks that can be `task`'s parent: open ones of its project that aren't children themselves. */
export function parentOptions(task: Task | null, project: string, tasks: readonly Task[]): Task[] {
  if (task && tasks.some((each) => each.parent === task.id)) return []
  return tasks
    .filter(
      (each) =>
        each.project === project && each.id !== task?.id && each.parent === null && !isClosed(each),
    )
    .toSorted(byPriority)
}

/** Tasks `task` can wait for: any of its project's but those already waiting on it. */
export function blockerOptions(task: Task | null, project: string, tasks: readonly Task[]): Task[] {
  const waiting = task ? waitersOf(task, tasks) : new Set<string>()
  return tasks
    .filter((each) => each.project === project && each.id !== task?.id && !waiting.has(each.id))
    .toSorted(byPriority)
}

/** Every task that waits on `task`, directly or through others. */
function waitersOf(task: Task, tasks: readonly Task[]): Set<string> {
  const found = new Set<string>()
  const next = [task.id]
  for (let id = next.pop(); id !== undefined; id = next.pop()) {
    for (const each of tasks) {
      if (each.blockedBy.includes(id) && !found.has(each.id)) {
        found.add(each.id)
        next.push(each.id)
      }
    }
  }
  return found
}

/** A task on the Board, with its thread once started and where it shows. */
export interface Entry {
  task: Task
  thread: Thread | undefined
  group: Group
  /** One of the tasks of the thread the Board is beside, which it marks. */
  mine: boolean
}

/** The tasks a thread works on: its own, and for a goal, the pieces it was split into. */
export function threadTasks(thread: Thread, tasks: readonly Task[]): ReadonlySet<TaskId> {
  const goal = thread.kind === 'goal' ? goalTaskOf(thread, tasks) : undefined
  return new Set(
    tasks
      .filter(
        (task) => task.thread === thread.id || (goal !== undefined && task.parent === goal.id),
      )
      .map((task) => task.id),
  )
}

/** The tasks of `project`, or of every project when `null`, most urgent first. */
export function entriesOf(
  project: string | null,
  tasks: readonly Task[],
  threads: readonly Thread[],
  mine: ReadonlySet<TaskId> = new Set(),
): Entry[] {
  return tasks
    .filter((task) => project === null || task.project === project)
    .toSorted(byPriority)
    .map((task) => {
      const thread = threads.find((each) => each.id === task.thread)
      return { task, thread, group: groupOf(task, thread), mine: mine.has(task.id) }
    })
}
