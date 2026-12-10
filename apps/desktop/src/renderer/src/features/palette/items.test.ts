import type { Thread } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import { search } from './items'

function thread(id: string, title: string, updatedAt: number, state: Thread['state'] = 'idle') {
  return { id, title, updatedAt, state, project: 'p' } as Thread
}

const labels = (items: { label: string }[]) => items.map((item) => item.label)

describe('search', () => {
  it('lists the newest threads before the actions when empty', () => {
    const threads = Array.from({ length: 10 }, (_, at) => thread(`t${at}`, `Thread ${at}`, at))
    const found = search('', threads, [])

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
    const found = search('>set', [thread('a', 'Settle the reset bug', 1)], [])
    expect(labels(found)).toEqual(['Settings', 'Settings: budgets', 'Settings: notifications'])
  })

  it('offers the next waiting thread only when one waits', () => {
    expect(labels(search('>next', [thread('a', 'A', 1)], []))).toEqual([])
    expect(labels(search('>next', [thread('a', 'A', 1, 'needsYou')], []))).toEqual([
      'Next thread that needs you',
    ])
  })
})
