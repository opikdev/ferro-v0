import type { Thread } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import { frozenOrder, grouped } from './order'

const NO_FILTER = { hiddenProjects: [], hiddenProviders: [] }

function thread(id: string, extra: Partial<Thread> = {}): Thread {
  return {
    id,
    project: 'p',
    title: id,
    kind: 'task',
    goal: null,
    provider: 'claude',
    model: null,
    effort: null,
    state: 'idle',
    worktree: { path: '/w', branch: 'b', base: 'c', target: 'main' },
    line: null,
    createdAt: 0,
    updatedAt: 0,
    archivedAt: null,
    pinnedAt: null,
    asks: null,
    queue: { prompts: [], paused: false },
    agent: null,
    ...extra,
  }
}

const ids = (threads: readonly Thread[]) => threads.map((each) => each.id)

describe('grouped', () => {
  it('sorts each thread into the group of what it needs from the user', () => {
    const groups = grouped(
      [
        thread('asks', { state: 'needsYou' }),
        thread('failed', { state: 'failed' }),
        thread('runs', { state: 'running' }),
        thread('finished'),
      ],
      [],
      NO_FILTER,
    )
    expect(ids(groups.needsYou)).toEqual(['asks', 'failed'])
    expect(ids(groups.working)).toEqual(['runs'])
    expect(ids(groups.done)).toEqual(['finished'])
  })

  it("leaves a goal's task threads to the goal", () => {
    const groups = grouped([thread('task', { goal: 'g' })], [], NO_FILTER)
    expect(groups.done).toEqual([])
  })

  it('puts pins first, earliest pinned on top, then the latest change', () => {
    const groups = grouped(
      [
        thread('old', { updatedAt: 1 }),
        thread('new', { updatedAt: 9 }),
        thread('pinned later', { pinnedAt: 20, updatedAt: 0 }),
        thread('pinned first', { pinnedAt: 10, updatedAt: 0 }),
      ],
      [],
      NO_FILTER,
    )
    expect(ids(groups.done)).toEqual(['pinned first', 'pinned later', 'new', 'old'])
  })

  it('keeps working threads in the order they started, however often they update', () => {
    const groups = grouped(
      [
        thread('first', { state: 'running', createdAt: 1, updatedAt: 99 }),
        thread('second', { state: 'running', createdAt: 2, updatedAt: 3 }),
      ],
      [],
      NO_FILTER,
    )
    expect(ids(groups.working)).toEqual(['second', 'first'])
  })

  it('hides the projects and agents the filter leaves out', () => {
    const groups = grouped(
      [
        thread('kept'),
        thread('other project', { project: 'q' }),
        thread('codex', { provider: 'codex' }),
      ],
      [],
      { hiddenProjects: ['q'], hiddenProviders: ['codex'] },
    )
    expect(ids(groups.done)).toEqual(['kept'])
  })
})

describe('frozenOrder', () => {
  it('keeps rows in place, drops the gone and adds the new at the end', () => {
    expect(frozenOrder(['a', 'b', 'c'], ['d', 'c', 'a'])).toEqual(['a', 'c', 'd'])
  })
})
