import type { Branch, Thread } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import { branchSections } from './branch-sections'

function branch(name: string, more: Partial<Branch> = {}): Branch {
  return {
    name,
    remote: name.startsWith('origin/'),
    current: false,
    committedAt: 0,
    ahead: 0,
    behind: 0,
    behindRemote: null,
    thread: null,
    ...more,
  }
}

const refresh = { id: 't1', title: 'Fix the token refresh race' } as Thread

const BRANCHES = [
  branch('main', { current: true }),
  branch('feat/billing'),
  branch('ferro/x7k2', { thread: 't1' }),
  branch('origin/release/1.4'),
]

function shown(query: string, more: { workIn?: 'worktree' | 'checkout'; showRemote?: boolean }) {
  return branchSections({
    branches: BRANCHES,
    defaultBranch: 'main',
    threads: [refresh],
    workIn: more.workIn ?? 'worktree',
    query,
    showRemote: more.showRemote ?? false,
  }).map((section) => [
    section.value,
    section.items.map((row) => (row.kind === 'branch' ? row.branch.name : `+${row.name}`)),
    section.folded ?? 0,
  ])
}

describe('branchSections', () => {
  it('puts the default first and folds remote-only branches', () => {
    expect(shown('', {})).toEqual([
      ['Default', ['main'], 0],
      ['Recent', ['feat/billing'], 0],
      ['Threads', ['ferro/x7k2'], 0],
      ['On origin only', [], 1],
    ])
  })

  it('leaves out thread branches for the checkout, and offers no new branch there', () => {
    expect(shown('fix/login', { workIn: 'checkout' })).toEqual([])
    expect(shown('', { workIn: 'checkout', showRemote: true })).toEqual([
      ['Default', ['main'], 0],
      ['Recent', ['feat/billing'], 0],
      ['On origin only', ['origin/release/1.4'], 0],
    ])
  })

  it('finds a thread branch by its title, and unfolds the remote while searching', () => {
    expect(shown('refresh', {})).toEqual([
      ['Threads', ['ferro/x7k2'], 0],
      ['New', ['+refresh'], 0],
    ])
    expect(shown('release', {})).toEqual([
      ['On origin only', ['origin/release/1.4'], 0],
      ['New', ['+release'], 0],
    ])
  })

  it('offers a new branch only for a free, plain name', () => {
    expect(shown('feat/billing', {})).toEqual([['Recent', ['feat/billing'], 0]])
    expect(shown('release/1.4', {})).toEqual([['On origin only', ['origin/release/1.4'], 0]])
    expect(shown('fix login', {})).toEqual([])
  })
})
