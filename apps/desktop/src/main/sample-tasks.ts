import type { Notice, Task, TaskStatus, ThreadId } from '@ferro/protocol'

/*
 * Dev only: the task methods for the sample tasks, changing them in memory as ferrod would,
 * without its checks.
 */

const RANK_STEP = 1024

const TASK_METHODS = new Set([
  'task.create',
  'task.edit',
  'task.setStatus',
  'task.move',
  'task.approve',
  'task.start',
  'task.discard',
  'goal.approveAll',
])

export interface SampleTasks {
  tasks: Task[]
  notify: (notice: Notice) => void
  /** Starts a thread for the task, as the scheduler would. */
  start: (task: Task) => ThreadId
}

export function isSampleTaskCall(method: string): boolean {
  return TASK_METHODS.has(method)
}

function field(params: unknown, key: string): unknown {
  return typeof params === 'object' && params !== null ? Reflect.get(params, key) : undefined
}

const FIELD_KEYS = [
  'title',
  'description',
  'criteria',
  'priority',
  'parent',
  'blockedBy',
  'delegate',
  'workflow',
  'provider',
  'model',
  'effort',
  'agent',
] as const

const STATUSES: readonly TaskStatus[] = ['triage', 'backlog', 'todo', 'started', 'done', 'canceled']

/** The task fields the form sent; samples trust the app's own calls. */
function fieldsOf(params: unknown): Record<string, unknown> {
  return Object.fromEntries(FIELD_KEYS.map((key) => [key, field(params, key)]))
}

function statusOf(params: unknown): TaskStatus {
  return STATUSES.find((each) => each === field(params, 'status')) ?? 'todo'
}

export function callSampleTask(sample: SampleTasks, method: string, params: unknown): unknown {
  const { tasks } = sample
  const find = (id: unknown): Task => {
    const found = tasks.find((each) => each.id === id)
    if (!found) throw new Error(`no sample task ${String(id)}`)
    return found
  }
  const save = (task: Task, more: object): Task => {
    Object.assign(task, more, { updatedAt: Date.now() })
    setTimeout(() => sample.notify({ method: 'task.updated', params: task }), 0)
    return task
  }
  switch (method) {
    case 'task.create': {
      const project = String(field(params, 'project'))
      const mine = tasks.filter((each) => each.project === project)
      const now = Date.now()
      const task: Task = {
        id: crypto.randomUUID(),
        project,
        number: Math.max(0, ...mine.map((each) => each.number)) + 1,
        title: '',
        description: '',
        criteria: [],
        priority: 'none',
        parent: null,
        blockedBy: [],
        status: statusOf(params),
        delegate: 'agent',
        workflow: 'ship',
        provider: 'claude',
        model: null,
        effort: null,
        madeBy: 'you',
        rank: Math.max(0, ...mine.map((each) => each.rank)) + RANK_STEP,
        thread: null,
        source: null,
        agent: null,
        createdAt: now,
        updatedAt: now,
      }
      Object.assign(task, fieldsOf(params))
      tasks.push(task)
      setTimeout(() => sample.notify({ method: 'task.updated', params: task }), 0)
      return task
    }
    case 'task.edit':
      return save(find(field(params, 'task')), fieldsOf(params))
    case 'task.setStatus':
      return save(find(field(params, 'task')), { status: statusOf(params) })
    case 'task.move': {
      const moving = find(field(params, 'task'))
      const before = tasks.find((each) => each.id === field(params, 'before'))
      const order = tasks
        .filter((each) => each.project === moving.project && each !== moving)
        .toSorted((a, b) => a.rank - b.rank)
      const at = before ? order.indexOf(before) : order.length
      order.splice(at, 0, moving)
      if (before) save(moving, { priority: before.priority })
      for (const [index, each] of order.entries()) save(each, { rank: (index + 1) * RANK_STEP })
      return null
    }
    case 'task.approve':
      save(find(field(params, 'task')), { status: 'todo' })
      return null
    case 'task.start': {
      const task = find(field(params, 'task'))
      save(task, { status: 'started', thread: sample.start(task) })
      return null
    }
    case 'task.discard': {
      const task = find(field(params, 'task'))
      tasks.splice(tasks.indexOf(task), 1)
      setTimeout(() => sample.notify({ method: 'task.removed', params: { task: task.id } }), 0)
      return null
    }
    case 'goal.approveAll': {
      const parent = tasks.find((each) => each.thread === field(params, 'goal'))
      for (const each of tasks)
        if (parent && each.parent === parent.id && each.status === 'triage')
          save(each, { status: 'todo' })
      return null
    }
    default:
      return null
  }
}
