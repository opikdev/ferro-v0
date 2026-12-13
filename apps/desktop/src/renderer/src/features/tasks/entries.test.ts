import type { Line, Project, Task, Thread } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import {
  blockerOptions,
  byPriority,
  entriesOf,
  groupOf,
  handleOf,
  parentOptions,
  progressOf,
} from './entries'

function task(id: string, extra: Partial<Task> = {}): Task {
  return {
    id,
    project: 'p',
    number: 1,
    title: id,
    description: '',
    criteria: [],
    priority: 'none',
    parent: null,
    blockedBy: [],
    status: 'todo',
    delegate: 'agent',
    workflow: 'ship',
    provider: 'claude',
    model: null,
    effort: null,
    madeBy: 'you',
    rank: 0,
    thread: null,
    source: null,
    agent: null,
    createdAt: 0,
    updatedAt: 0,
    ...extra,
  }
}

function thread(state: Thread['state'], line: Partial<Line> | null, extra: Partial<Thread> = {}) {
  const made: Thread = {
    id: 't',
    project: 'p',
    title: 't',
    kind: 'task',
    goal: null,
    provider: 'claude',
    model: null,
    effort: null,
    state,
    worktree: { path: '/w', branch: 'b', base: 'c', target: 'main' },
    line: line && {
      workflow: 'ship',
      stage: 'build',
      rounds: 0,
      gate: null,
      pr: null,
      mergeWhenGreen: false,
      ...line,
    },
    createdAt: 0,
    updatedAt: 0,
    archivedAt: null,
    pinnedAt: null,
    asks: null,
    queue: { prompts: [], paused: false },
    agent: null,
    ...extra,
  }
  return made
}

describe('groupOf', () => {
  it('takes a started task from its thread, and the rest from its status', () => {
    const started = task('a', { status: 'started', thread: 't' })
    const pr = { number: 7, url: '', head: 'h', ci: 'pending' as const }

    expect(groupOf(task('a', { status: 'triage' }), undefined)).toBe('triage')
    expect(groupOf(started, thread('running', { stage: 'checks' }))).toBe('inProgress')
    expect(groupOf(started, thread('running', { stage: 'review' }))).toBe('inReview')
    expect(groupOf(started, thread('idle', { stage: 'merge', pr }))).toBe('inReview')
    expect(groupOf(started, thread('needsYou', { gate: { type: 'ship' } }))).toBe('needsYou')
    expect(groupOf(started, thread('failed', null))).toBe('needsYou')
    expect(groupOf(started, thread('idle', { stage: 'done' }))).toBe('done')
  })

  it("keeps a goal in progress whatever its Planner's thread is doing", () => {
    const goal = task('g', { status: 'started', thread: 't' })
    expect(groupOf(goal, thread('needsYou', null, { kind: 'goal' }))).toBe('inProgress')
  })
})

describe('handleOf', () => {
  it("names a task by its project's first letters and its number", () => {
    const project: Project = {
      id: 'p',
      name: 'my-app',
      path: '/a',
      defaultBranch: 'main',
      addedAt: 0,
      trust: 'trusted',
      color: 'sky',
      letters: 'F',
      missing: false,
      scratch: false,
    }
    expect(handleOf(task('a', { number: 12 }), project)).toBe('MYA-12')
    expect(handleOf(task('a', { number: 3 }), { ...project, name: '42' })).toBe('T-3')
  })
})

describe('ordering', () => {
  it('puts urgent work first, then the order the user dragged', () => {
    const tasks = [
      task('low', { priority: 'low', rank: 1 }),
      task('later', { priority: 'urgent', rank: 3 }),
      task('first', { priority: 'urgent', rank: 2 }),
      task('none', { rank: 0 }),
    ]
    expect(tasks.toSorted(byPriority).map((each) => each.id)).toEqual([
      'first',
      'later',
      'low',
      'none',
    ])
    expect(entriesOf('p', [...tasks, task('x', { project: 'q' })], []).length).toBe(4)
  })
})

describe('progressOf', () => {
  it('counts done children out of those not canceled', () => {
    const parent = task('g')
    const tasks = [
      parent,
      task('a', { parent: 'g', status: 'done' }),
      task('b', { parent: 'g', status: 'canceled' }),
      task('c', { parent: 'g' }),
    ]
    expect(progressOf(parent, tasks)).toEqual({ done: 1, total: 2 })
  })
})

describe('choices', () => {
  it('offers only parents that keep one level', () => {
    const goal = task('g')
    const child = task('c', { parent: 'g' })
    const loose = task('l')
    const tasks = [goal, child, loose]

    expect(parentOptions(loose, 'p', tasks).map((each) => each.id)).toEqual(['g'])
    expect(parentOptions(goal, 'p', tasks)).toEqual([])
  })

  it('never offers a blocker that would make a loop', () => {
    const first = task('a')
    const second = task('b', { blockedBy: ['a'] })
    const third = task('c', { blockedBy: ['b'] })
    const tasks = [first, second, third]

    expect(blockerOptions(first, 'p', tasks)).toEqual([])
    expect(blockerOptions(third, 'p', tasks).map((each) => each.id)).toEqual(['a', 'b'])
  })
})
