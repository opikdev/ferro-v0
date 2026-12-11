import type { Project, Thread } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import { search } from './items'

function thread(id: string, title: string, updatedAt: number, state: Thread['state'] = 'idle') {
  return { id, title, updatedAt, state, project: 'p' } as Thread
}

const labels = (items: { label: string }[]) => items.map((item) => item.label)

describe('search', () => {
  it('lists the newest threads before the actions when empty', () => {
    const threads = Array.from({ length: 10 }, (_, at) => thread(`t${at}`, `Thread ${at}`, at))
    const found = search('', { threads, projects: [], updatable: false })

    expect(labels(found.filter((item) => item.group === 'Threads'))).toEqual([
      'Thread 9',
      'Thread 8',
      'Thread 7',
      'Thread 6',
      'Thread 5',
      'Thread 4',
      'Thread 3',
      'Thread 2',
    ])
    expect(found.at(-1)?.group).toBe('Actions')
  })

  it('searches only actions after >', () => {
    const found = search('>set', {
      threads: [thread('a', 'Settle the reset bug', 1)],
      projects: [],
      updatable: false,
    })
    expect(labels(found.filter((item) => item.group === 'Actions'))).toEqual(['Settings'])
    expect(found.some((item) => item.group === 'Threads')).toBe(false)
  })

  it('finds a Settings row by name, only once words are typed', () => {
    const context = { threads: [], projects: [], updatable: false }
    const [first] = search('>fix rounds', context)
    expect(first).toMatchObject({ group: 'Settings', label: 'Fix rounds', aside: 'Projects' })
    expect(search('', context).some((item) => item.group === 'Settings')).toBe(false)
  })

  it('offers to check for updates only in a build that can update', () => {
    const context = { threads: [], projects: [] }
    expect(labels(search('>update', { ...context, updatable: false }))).toEqual([])
    expect(labels(search('>update', { ...context, updatable: true }))).toEqual([
      'Check for updates',
    ])
  })

  it('offers the next waiting thread only when one waits', () => {
    expect(
      labels(search('>next', { threads: [thread('a', 'A', 1)], projects: [], updatable: false })),
    ).toEqual([])
    expect(
      labels(
        search('>next', {
          threads: [thread('a', 'A', 1, 'needsYou')],
          projects: [],
          updatable: false,
        }),
      ),
    ).toEqual(['Next thread that needs you'])
  })

  it('offers only the layouts whose cards can show the thread the user is in', () => {
    const plain = { id: 'p', defaultBranch: null } as Project
    const repo = { id: 'p', defaultBranch: 'main' } as Project
    const anchor = thread('t', 'Notes', 0)
    const layouts = (projects: Project[]) =>
      labels(search('>lay out', { threads: [], projects, updatable: false, anchor }))

    expect(layouts([repo])).toEqual([
      'Lay out cards to review',
      'Lay out cards to ship',
      'Lay out cards to develop',
    ])
    expect(layouts([plain])).toEqual(['Lay out cards to develop'])
  })
})
