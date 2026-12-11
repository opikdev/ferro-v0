import type { Project, Thread, WorktreeFile } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import { type Context, type Found, search } from './items'

function thread(id: string, title: string, updatedAt: number, state: Thread['state'] = 'idle') {
  return { id, title, updatedAt, state, project: 'p', line: null, asks: [] } as unknown as Thread
}

const project = { id: 'p', name: 'ferro', defaultBranch: 'main', missing: false } as Project

function context(more: Partial<Context> = {}): Context {
  return {
    threads: [],
    projects: [project],
    updatable: false,
    cardCommands: [],
    anchor: undefined,
    anchorDone: false,
    named: [],
    agents: null,
    files: { state: 'none' },
    connected: true,
    recent: [],
    now: 100,
    ...more,
  }
}

const shown = (found: Found) =>
  Object.fromEntries(
    found.sections.map((section) => [section.group, section.items.map((item) => item.label)]),
  )

describe('search', () => {
  it('opens on what needs you, what you opened lately, then a few actions', () => {
    const threads = [
      thread('a', 'Old', 1),
      thread('b', 'Waiting', 2, 'needsYou'),
      ...Array.from({ length: 8 }, (_, at) => thread(`n${at}`, `New ${at}`, 10 + at)),
    ]
    const found = search('', context({ threads, recent: ['thread:a'] }))

    expect(shown(found)).toEqual({
      'Needs you': ['Waiting'],
      Recent: ['Old', 'New 7', 'New 6', 'New 5', 'New 4', 'New 3'],
      Actions: [
        'New thread',
        'Next thread that needs you',
        'Open the board',
        'Add a project',
        'Toggle sidebar',
      ],
    })
  })

  it('puts an exact action on top, above a thread with the word in it', () => {
    const found = search(
      'new thread',
      context({ threads: [thread('a', 'New thread button looks off', 1)] }),
    )
    expect(found.sections[0]).toMatchObject({ group: 'Top', items: [{ label: 'New thread' }] })
    expect(shown(found).Threads).toEqual(['New thread button looks off'])
  })

  it('finds letters in order and says which ones matched', () => {
    const found = search('pskey', context({ threads: [thread('a', 'Add passkey sign-in', 1)] }))
    expect(found.sections.find((section) => section.group === 'Threads')?.items[0]).toMatchObject({
      label: 'Add passkey sign-in',
      positions: [4, 6, 8, 9, 10],
    })
  })

  it('searches only actions and settings after >, settings once words are typed', () => {
    const threads = [thread('a', 'Settle the reset bug', 1)]
    expect(Object.keys(shown(search('>', context({ threads }))))).toEqual(['Actions'])
    expect(shown(search('>sett', context({ threads }))).Actions).toEqual(['Settings'])
    const found = shown(search('>budget', context({ threads })))
    expect(found.Settings).toContain('Daily budget')
    expect(found.Threads).toBeUndefined()
  })

  it('offers updates only when the build can update itself', () => {
    expect(shown(search('>update', context())).Actions).toBeUndefined()
    expect(shown(search('>update', context({ updatable: true }))).Actions).toEqual([
      'Check for updates…',
    ])
  })

  it('lists every thread after @thread, waiting ones first', () => {
    const threads = Array.from({ length: 12 }, (_, at) => thread(`t${at}`, `T${at}`, at))
    threads.push(thread('w', 'Waits', 0, 'needsYou'))
    const listed = shown(search('@thread ', context({ threads }))).Threads ?? []
    expect(listed).toHaveLength(13)
    expect(listed[0]).toBe('Waits')
  })

  it("finds the open thread's files after @file, and says when there's no thread", () => {
    const anchor = thread('a', 'Calc', 1)
    const value: WorktreeFile[] = [
      { path: 'src/calc.py', status: 'modified' },
      { path: 'docs/calculus.md', status: null },
      { path: 'README.md', status: null },
    ]
    const found = search('@file calc', context({ anchor, files: { state: 'ready', value } }))
    expect(found.sections[0]?.items.map((item) => [item.label, item.detail, item.aside])).toEqual([
      ['calc.py', 'src', 'M'],
      ['calculus.md', 'docs', undefined],
    ])
    expect(search('@file calc', context()).notice).toBe('noThread')
  })

  it('hides threads without the background service, and says so', () => {
    const found = search('', context({ threads: [thread('a', 'One', 1)], connected: false }))
    expect(found.notice).toBe('offline')
    expect(Object.keys(shown(found))).toEqual(['Actions'])
  })
})
