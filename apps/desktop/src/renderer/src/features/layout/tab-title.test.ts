import type { Thread } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import { tabTitle } from './tab-title'
import { DRAFT, PICKER, type TabContent, tabId, threadContent } from './tabs'

function thread(id: string, title: string, state: Thread['state'] = 'idle'): Thread {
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
    updatedAt: 0,
    archivedAt: null,
    pinnedAt: null,
    asks: null,
    queue: { prompts: [], paused: false },
    agent: null,
  }
}

const threads = [
  thread('a', 'Fix the login redirect loop on Safari', 'needsYou'),
  thread('b', 'Docs', 'running'),
]
const context = { threads, anchor: 'a', loaded: true }
const title = (content: TabContent, extra = {}) =>
  tabTitle({ id: tabId(0), ...content }, { ...context, ...extra })

describe('tabTitle', () => {
  it('names a Thread tab after its thread, shortened, with what it needs', () => {
    expect(title(threadContent('a'))).toEqual({
      label: 'Fix the login redirect…',
      hint: 'Thread · Fix the login redirect loop on Safari',
      mark: 'needsYou',
      muted: false,
    })
    expect(title(threadContent('b')).mark).toBe('working')
  })

  it('names drafts and pickers', () => {
    expect(title(DRAFT).label).toBe('New thread')
    expect(title(PICKER).label).toBe('New tab')
  })

  it('names a companion by its kind, and adds the thread when pinned elsewhere', () => {
    expect(title({ kind: 'changes', ref: 'follow' }).label).toBe('Changes')
    expect(title({ kind: 'changes', ref: { thread: 'a' } }).label).toBe('Changes')
    expect(title({ kind: 'changes', ref: { thread: 'b' } }).label).toBe('Changes · Docs')
  })

  it('says a missing thread is loading until the list arrives, then that it is gone', () => {
    expect(title(threadContent('z'), { loaded: false })).toMatchObject({ label: 'Loading…' })
    expect(title(threadContent('z'))).toMatchObject({ label: 'Thread gone', muted: true })
  })

  it('names the thread a companion follows once more than one thread is open', () => {
    expect(title({ kind: 'shell', ref: 'follow' }).label).toBe('Terminal')
    expect(title({ kind: 'shell', ref: 'follow' }, { several: true }).label).toBe(
      'Terminal · Fix the login redirect…',
    )
    expect(title({ kind: 'files', ref: { thread: 'a' } }, { several: true }).label).toBe(
      'Files · Fix the login redirect…',
    )
  })
})
