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
  branch('main', { current: true, committedAt: 9 }),
  branch('feat/billing', { committedAt: 5 }),
  branch('ferro/x7k2', { thread: 't1', committedAt: 7 }),
  branch('origin/release/1.4', { committedAt: 8 }),
]

function shown(
  query: string,
  more: { workIn?: 'worktree' | 'checkout'; showAll?: boolean; branches?: Branch[] } = {},
) {
  const { sections, more: hidden } = branchSections({
    branches: more.branches ?? BRANCHES,
    defaultBranch: 'main',
    threads: [refresh],
    workIn: more.workIn ?? 'worktree',
    query,
    showAll: more.showAll ?? false,
  })
  return {
    sections: sections.map((section) => [
      section.value,
      section.items.map((row) => (row.kind === 'branch' ? row.branch.name : `+${row.name}`)),
    ]),
    more: hidden,
  }
}

describe('branchSections', () => {
  it('puts the default first, then your branches newest first, and counts the rest', () => {
    expect(shown('')).toEqual({
      sections: [
        ['Default', ['main']],
        ['Yours', ['ferro/x7k2', 'feat/billing']],
      ],
      more: 1,
    })
  })

  it('shows only your newest few until asked for all', () => {
    const many = [
      branch('main', { committedAt: 100 }),
      ...Array.from({ length: 7 }, (_, index) => branch(`b${index}`, { committedAt: index })),
    ]
    expect(shown('', { branches: many })).toEqual({
      sections: [
        ['Default', ['main']],
        ['Yours', ['b6', 'b5', 'b4', 'b3', 'b2']],
      ],
      more: 2,
    })
    expect(shown('', { branches: many, showAll: true }).sections[1]?.[1]).toHaveLength(7)
  })

  it('leaves out thread branches for the checkout, and offers no new branch there', () => {
    expect(shown('fix/login', { workIn: 'checkout' }).sections).toEqual([])
    expect(shown('', { workIn: 'checkout', showAll: true }).sections).toEqual([
      ['Default', ['main']],
      ['Yours', ['feat/billing']],
      ['On origin only', ['origin/release/1.4']],
    ])
  })

  it('lists matches before a free typed name, threads found by their title', () => {
    expect(shown('refresh').sections).toEqual([
      ['Matching', ['ferro/x7k2']],
      ['New', ['+refresh']],
    ])
    expect(shown('release').sections).toEqual([
      ['On origin only', ['origin/release/1.4']],
      ['New', ['+release']],
    ])
    expect(shown('dark-mode').sections).toEqual([['New', ['+dark-mode']]])
  })

  it('offers a new branch only for a free, plain name', () => {
    expect(shown('feat/billing').sections).toEqual([['Matching', ['feat/billing']]])
    expect(shown('release/1.4').sections).toEqual([['On origin only', ['origin/release/1.4']]])
    expect(shown('fix login').sections).toEqual([])
  })
})
