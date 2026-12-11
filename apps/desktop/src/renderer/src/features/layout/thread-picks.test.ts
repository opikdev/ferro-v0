import type { Project, Thread } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import { threadPicks } from './thread-picks'

const project: Project = {
  id: 'p',
  name: 'ferro',
  path: '/ferro',
  defaultBranch: 'main',
  addedAt: 0,
  trust: 'trusted',
  color: 'sky',
  letters: 'F',
  missing: false,
}

function thread(id: string, title: string, state: Thread['state'], updatedAt: number): Thread {
  return {
    id,
    project: 'p',
    title,
    kind: 'task',
    goal: null,
    runtime: 'claude',
    model: null,
    effort: null,
    state,
    worktree: { path: '/w', branch: 'b', base: 'c', target: 'main' },
    line: null,
    createdAt: 0,
    updatedAt,
    archivedAt: null,
    pinnedAt: null,
    asks: null,
    queue: { prompts: [], paused: false },
    agent: null,
  }
}

const sources = (threads: Thread[], seen = {}) => ({
  threads,
  projects: [project],
  tasks: [],
  seen,
})

const titles = (picks: ReturnType<typeof threadPicks>) =>
  picks.groups.map((group) => [group.label, group.threads.map((each) => each.title)])

describe('threadPicks', () => {
  it('groups like the sidebar, with the latest first', () => {
    const picks = threadPicks(
      '',
      sources([
        thread('a', 'Calendar sync', 'idle', 1),
        thread('b', 'Fix login', 'needsYou', 2),
        thread('c', 'Billing page', 'running', 3),
        thread('d', 'Docs', 'idle', 4),
      ]),
    )

    expect(titles(picks)).toEqual([
      ['Needs you', ['Fix login']],
      ['Working', ['Billing page']],
      ['Recent', ['Docs', 'Calendar sync']],
    ])
  })

  it('counts a thread the user just looked at as recent', () => {
    const picks = threadPicks(
      '',
      sources([thread('a', 'Old', 'idle', 1), thread('b', 'New', 'idle', 5)], { a: 9 }),
    )

    expect(titles(picks)).toEqual([['Recent', ['Old', 'New']]])
  })

  it('shows a few recent threads until the user types', () => {
    const many = Array.from({ length: 12 }, (_, at) => thread(`t${at}`, `Task ${at}`, 'idle', at))

    expect(threadPicks('', sources(many)).groups[0]?.threads).toHaveLength(8)
    expect(threadPicks('', sources(many)).more).toBe(true)
    expect(threadPicks('task', sources(many)).groups[0]?.threads).toHaveLength(12)
  })

  it('matches the title or the project, best match first', () => {
    const threads = [thread('a', 'Recalibrate', 'idle', 2), thread('b', 'Calendar', 'idle', 1)]

    expect(titles(threadPicks('cal', sources(threads)))).toEqual([
      ['Recent', ['Calendar', 'Recalibrate']],
    ])
    expect(titles(threadPicks('ferro', sources(threads)))).toEqual([
      ['Recent', ['Recalibrate', 'Calendar']],
    ])
    expect(threadPicks('zzz', sources(threads)).groups).toEqual([])
  })

  it('lists at most 50 and says there are more', () => {
    const many = Array.from({ length: 60 }, (_, at) =>
      thread(`t${at}`, `Task ${at}`, 'running', at),
    )
    const picks = threadPicks('task', sources(many))

    expect(picks.groups[0]?.threads).toHaveLength(50)
    expect(picks.more).toBe(true)
  })
})
