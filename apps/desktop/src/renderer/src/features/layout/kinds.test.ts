import type { Project, Thread } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import { kindApplies } from './kinds'

const repo = { id: 'repo', defaultBranch: 'main' } as Project
const plain = { id: 'plain', defaultBranch: null } as Project
const projects = [repo, plain]
const task = (project: string): Pick<Thread, 'kind' | 'project'> => ({ kind: 'task', project })
const goal: Pick<Thread, 'kind' | 'project'> = { kind: 'goal', project: 'repo' }

describe('kindApplies', () => {
  it('shows every kind for a thread in a git project', () => {
    for (const kind of ['changes', 'files', 'shell', 'devServer', 'preview', 'board'] as const)
      expect(kindApplies(kind, task('repo'), projects)).toBe(true)
  })

  it('has no changes for a folder outside git, but its files and shell still work', () => {
    expect(kindApplies('changes', task('plain'), projects)).toBe(false)
    expect(kindApplies('files', task('plain'), projects)).toBe(true)
    expect(kindApplies('shell', task('plain'), projects)).toBe(true)
  })

  it('gives a goal only what spans its tasks', () => {
    expect(kindApplies('files', goal, projects)).toBe(false)
    expect(kindApplies('shell', goal, projects)).toBe(false)
    expect(kindApplies('board', goal, projects)).toBe(true)
  })

  it('gives the new-thread screen only the Board', () => {
    expect(kindApplies('board', null, projects)).toBe(true)
    expect(kindApplies('changes', null, projects)).toBe(false)
    expect(kindApplies('preview', null, projects)).toBe(false)
  })
})
