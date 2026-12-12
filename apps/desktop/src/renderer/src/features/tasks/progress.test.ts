import type { Line, Task, Thread } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import {
  goalNeed,
  goalSummary,
  needOf,
  type Piece,
  pieceStatus,
  piecesOf,
  threadStatus,
} from './progress'

const GOAL = 'goal'
/** The task that stands for the goal thread; the tests' tasks are its children. */
const PARENT = 'parent'

function task(id: string, status: Task['status'], extra: Partial<Task> = {}): Task {
  return {
    id: id,
    project: 'p',
    number: 1,
    title: `Task ${id}`,
    description: '',
    criteria: [],
    priority: 'none',
    parent: PARENT,
    blockedBy: [],
    status,
    delegate: 'agent',
    workflow: 'ship',
    provider: 'claude',
    model: null,
    effort: null,
    madeBy: 'planner',
    rank: 0,
    thread: null,
    source: null,
    agent: null,
    createdAt: 0,
    updatedAt: 0,
    ...extra,
  }
}

function thread(id: string, state: Thread['state'], line: Partial<Line> | null): Thread {
  return {
    id: id,
    project: 'p',
    title: id,
    kind: 'task',
    goal: GOAL,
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
  }
}

describe('pieceStatus', () => {
  it('says what a task to do waits for', () => {
    const first = task('a', 'todo')
    const second = task('b', 'todo', { blockedBy: [first.id] })
    const tasks = [first, second]

    expect(pieceStatus({ task: second, thread: undefined }, tasks)).toEqual({
      column: 'drafts',
      text: 'Waits for Task a',
    })
    expect(pieceStatus({ task: first, thread: undefined }, tasks).text).toBe(
      'Starts when a slot frees up',
    )
  })

  it("follows a started task's thread down its line", () => {
    const started = task('a', 'started')
    const at = (state: Thread['state'], line: Partial<Line>) =>
      pieceStatus({ task: started, thread: thread('t', state, line) }, [started])

    expect(at('running', { stage: 'review' })).toEqual({ column: 'working', text: 'Review' })
    expect(at('needsYou', { gate: { type: 'merge' } })).toEqual({
      column: 'needsYou',
      text: 'Ready to merge',
    })
    expect(at('idle', { stage: 'done' })).toEqual({ column: 'done', text: 'Merged' })
  })
})

describe('goalSummary', () => {
  it('leads with what needs the user', () => {
    const waiting = task('a', 'started', { thread: 't' })
    const pieces: Piece[] = [
      { task: waiting, thread: thread('t', 'needsYou', {}) },
      { task: task('b', 'triage'), thread: undefined },
    ]
    expect(goalSummary(pieces, [waiting]).text).toBe('2 tasks · 1 needs you')
    expect(goalSummary(pieces.slice(1), []).text).toBe('1 task · 1 to approve')
  })

  it('names what a waiting goal needs', () => {
    const waiting = task('a', 'started', { thread: 't' })
    const pieces: Piece[] = [
      { task: waiting, thread: thread('t', 'needsYou', {}) },
      { task: task('b', 'triage'), thread: undefined },
    ]
    expect(goalNeed(pieces, [waiting]).label).toBe('1 task waiting')
    expect(goalNeed(pieces.slice(1), []).label).toBe('Tasks to approve')
  })

  it('counts a goal done once every task merged', () => {
    const merged = task('a', 'started')
    const pieces = [{ task: merged, thread: thread('t', 'idle', { stage: 'done' }) }]
    expect(goalSummary(pieces, [merged])).toEqual({ column: 'done', text: '1 task · all done' })
  })
})

describe('piecesOf', () => {
  it("pairs a goal's tasks with their threads", () => {
    const goal = thread(GOAL, 'idle', null)
    const parent = task(PARENT, 'started', { parent: null, thread: GOAL })
    const started = task('a', 'started', { thread: 't' })
    const other = task('b', 'triage', { parent: 'other' })
    const pieces = piecesOf(goal, [parent, started, other], [thread('t', 'running', {})])

    expect(pieces.map((piece) => [piece.task.id, piece.thread?.id])).toEqual([['a', 't']])
  })
})

function asking(asks: Thread['asks']) {
  return needOf({ ...thread('t', 'needsYou', null), asks })
}

describe('threadStatus', () => {
  it('names the merge a finished line ended in', () => {
    const pr = { number: 42, url: 'https://example.com/pr/42', head: 'h', ci: 'passed' as const }
    expect(threadStatus(thread('t', 'idle', { stage: 'done', pr }))).toEqual({
      column: 'done',
      text: 'Merged #42',
    })
  })

  it('keeps a thread with an open pull request working while CI runs', () => {
    const pr = { number: 7, url: 'https://example.com/pr/7', head: 'h', ci: 'pending' as const }
    expect(threadStatus(thread('t', 'idle', { stage: 'ship', pr }))).toEqual({
      column: 'working',
      text: 'PR #7 · CI',
    })
  })

  it('names the kind of answer a waiting thread needs', () => {
    expect(
      asking({ type: 'approval', request: 'r', summary: 'Run the migrations', detail: null }),
    ).toEqual({
      label: 'Approval',
      tone: 'attention',
    })
    expect(
      asking({ type: 'question', request: 'r', prompts: ['Which database?'], choices: [] }).label,
    ).toBe('Question')
    expect(
      asking({ type: 'question', request: 'r', prompts: ['One?', 'Two?'], choices: [] }).label,
    ).toBe('2 questions')
    expect(asking({ type: 'planReview' }).label).toBe('Plan review')
    expect(asking(null).label).toBe('Reply')
  })

  it('gives each kind its own colour', () => {
    const tones = [
      asking({ type: 'approval', request: 'r', summary: 'Run it', detail: null }),
      asking({ type: 'question', request: 'r', prompts: ['Which?'], choices: [] }),
      asking({ type: 'planReview' }),
      asking(null),
      needOf(thread('t', 'needsYou', { gate: { type: 'ship' } })),
      needOf(thread('t', 'needsYou', { gate: { type: 'merge' } })),
      needOf(thread('t', 'needsYou', { gate: { type: 'stuck', reason: 'Closed' } })),
      needOf(thread('t', 'failed', null)),
    ].map((need) => need.tone)
    expect(new Set(tones).size).toBe(8)
  })

  it('tells good news from trouble', () => {
    const shipping = thread('t', 'needsYou', { gate: { type: 'ship' } })
    expect(needOf(shipping)).toEqual({ label: 'Ready to ship', tone: 'progress' })
    const gate = { type: 'stuck' as const, reason: 'The pull request was closed without merging.' }
    expect(needOf(thread('t', 'needsYou', { gate }))).toEqual({
      label: 'Stopped',
      tone: 'stopped',
    })
    expect(needOf(thread('t', 'failed', null))).toEqual({ label: 'Error', tone: 'destructive' })
  })

  it('says nothing for a plain thread that finished', () => {
    expect(threadStatus(thread('t', 'idle', null))).toEqual({ column: 'done', text: '' })
  })
})
