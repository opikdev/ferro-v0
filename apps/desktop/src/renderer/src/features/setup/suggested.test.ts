import type { ProjectSuggestion } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import { preTicked, sessionsLabel } from './suggested'

const folder = (name: string, recent: number): ProjectSuggestion => ({
  path: `/work/${name}`,
  name,
  sessions: recent + 2,
  recent,
  lastUsed: 0,
})

describe('suggested projects', () => {
  it('ticks folders with three or more sessions this month, at most three', () => {
    const ticked = preTicked([
      folder('a', 9),
      folder('b', 3),
      folder('c', 2),
      folder('d', 5),
      folder('e', 4),
    ])
    expect([...ticked]).toEqual(['/work/a', '/work/b', '/work/d'])
  })

  it('ticks nothing when no folder is busy', () => {
    expect(preTicked([folder('a', 2), folder('b', 0)]).size).toBe(0)
  })

  it('says one session or many', () => {
    expect(sessionsLabel(1)).toBe('1 session')
    expect(sessionsLabel(41)).toBe('41 sessions')
  })
})
