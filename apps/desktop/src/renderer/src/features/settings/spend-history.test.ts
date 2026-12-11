import { describe, expect, it } from 'vitest'

import { weekByProject } from './spend-history'

describe('weekByProject', () => {
  it('adds up each project across the week, biggest first, with a slot for every day', () => {
    const weeks = weekByProject([
      { date: '2026-12-09', projects: [{ project: 'a', micros: 100 }] },
      { date: '2026-12-10', projects: [] },
      {
        date: '2026-12-11',
        projects: [
          { project: 'a', micros: 50 },
          { project: 'b', micros: 400 },
        ],
      },
    ])
    expect(weeks).toEqual([
      { project: 'b', days: [0, 0, 400], total: 400 },
      { project: 'a', days: [100, 0, 50], total: 150 },
    ])
  })

  it('is empty for a week with nothing spent', () => {
    expect(weekByProject([{ date: '2026-12-11', projects: [] }])).toEqual([])
  })
})
