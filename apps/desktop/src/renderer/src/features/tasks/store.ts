import type {
  EditTask,
  NewTask,
  Notice,
  ProjectId,
  Task,
  TaskId,
  TaskStatus,
  ThreadId,
} from '@ferro/protocol'
import { create } from 'zustand'

import { useDaemonStatus } from '@/features/daemon/status'
import { attempt } from '@/features/threads/store'

interface TasksState {
  tasks: Task[]
}

export const useTasks = create<TasksState>()(() => ({ tasks: [] }))

/** How many of the project's tasks wait in Triage for the user to accept. */
export function useTriageCount(project: ProjectId | null): number {
  return useTasks((state) =>
    project === null
      ? 0
      : state.tasks.filter((task) => task.project === project && task.status === 'triage').length,
  )
}

/** Keeps the tasks in step with ferrod; returns a function that stops. */
export function syncTasks(): () => void {
  const stopNotices = window.ferro.onNotice(receive)
  const stopStatus = useDaemonStatus.subscribe((status, previous) => {
    if (status.state === 'connected' && previous.state !== 'connected') void attempt(refresh)
  })
  if (useDaemonStatus.getState().state === 'connected') void attempt(refresh)
  return () => {
    stopNotices()
    stopStatus()
  }
}

/** Adds a task; resolves to it, or to nothing when ferrod refused and said why. */
export function createTask(task: NewTask): Promise<Task | undefined> {
  return attempt(() => window.ferro.request('task.create', task))
}

export function editTask(task: EditTask): Promise<Task | undefined> {
  return attempt(() => window.ferro.request('task.edit', task))
}

export function setTaskStatus(task: TaskId, status: TaskStatus): void {
  void attempt(() => window.ferro.request('task.setStatus', { task, status }))
}

/** Places `task` just above `before`, or last. */
export function moveTask(task: TaskId, before: TaskId | null): void {
  void attempt(() => window.ferro.request('task.move', { task, before }))
}

export function approveTask(task: TaskId): void {
  void attempt(() => window.ferro.request('task.approve', { task }))
}

export function approveGoal(goal: ThreadId): void {
  void attempt(() => window.ferro.request('goal.approveAll', { goal }))
}

export function startTask(task: TaskId): void {
  void attempt(() => window.ferro.request('task.start', { task }))
}

export function discardTask(task: TaskId): void {
  void attempt(() => window.ferro.request('task.discard', { task }))
}

async function refresh(): Promise<void> {
  const tasks = await window.ferro.request('task.list', null)
  useTasks.setState({ tasks })
}

function receive(notice: Notice): void {
  switch (notice.method) {
    case 'task.updated': {
      const task = notice.params
      useTasks.setState((state) => {
        const index = state.tasks.findIndex((each) => each.id === task.id)
        return index < 0
          ? { tasks: [...state.tasks, task] }
          : { tasks: state.tasks.with(index, task) }
      })
      return
    }
    case 'task.removed':
      useTasks.setState((state) => ({
        tasks: state.tasks.filter((task) => task.id !== notice.params.task),
      }))
      return
    case 'thread.event':
    case 'thread.delta':
    case 'thread.updated':
    case 'thread.removed':
    case 'speech.updated':
    case 'terminal.output':
    case 'terminal.updated':
    case 'project.updated':
    case 'project.removed':
    case 'project.cloneProgress':
    case 'settings.updated':
    case 'spend.updated':
    case 'budget.warned':
    case 'setup.output':
      return
  }
}
