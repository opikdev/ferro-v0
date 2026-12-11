import type { Item } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import { findMatches, indexesOf } from './search'
import { EMPTY_TRANSCRIPT, type Transcript, type Turn } from './transcript'

const ROOT = '/work/tree'

function turn(id: string, prompt: string, items: Item[]): Turn {
  return {
    id,
    prompt,
    attachments: [],
    source: 'user',
    items,
    times: {},
    status: 'completed',
    error: null,
    startedAt: 0,
    endedAt: 1,
    totals: { durationMs: null, costMicros: null, model: null },
    steers: [],
    setup: null,
    after: [],
  }
}

function transcript(...turns: Turn[]): Transcript {
  return { ...EMPTY_TRANSCRIPT, turns }
}

const reply: Item = {
  id: 'reply',
  status: 'done',
  kind: { type: 'assistantMessage', text: 'The Token is refreshed; the token lives a day.' },
}
const command: Item = {
  id: 'cmd',
  status: 'done',
  kind: {
    type: 'tool',
    kind: { type: 'command' },
    target: 'pnpm test',
    output: 'token.test.ts ok',
  },
}
const read: Item = {
  id: 'read',
  status: 'done',
  kind: { type: 'tool', kind: { type: 'read' }, target: `${ROOT}/src/token.ts` },
}
const thought: Item = {
  id: 'thought',
  status: 'done',
  kind: { type: 'reasoning', text: 'the token again' },
}

describe('findMatches', () => {
  it('finds every match, case aside, in prompts, replies, step targets and output, in order', () => {
    const found = findMatches(
      transcript(turn('t1', 'Why does the token expire?', [reply, command, read, thought])),
      'TOKEN',
      ROOT,
    )

    expect(found).toEqual([
      { anchor: 't1', holder: 't1:prompt', nth: 0 },
      { anchor: 't1:body', holder: 'reply', nth: 0 },
      { anchor: 't1:body', holder: 'reply', nth: 1 },
      { anchor: 't1:body', holder: 'cmd', nth: 0 },
      { anchor: 't1:body', holder: 'read', nth: 0 },
    ])
  })

  it('reads a step by the path its row shows, not the absolute one', () => {
    expect(findMatches(transcript(turn('t1', 'Go', [read])), 'tree', ROOT)).toEqual([])
  })

  it('finds nothing for a blank query', () => {
    expect(findMatches(transcript(turn('t1', 'Go', [reply])), '  ', ROOT)).toEqual([])
  })
})

describe('indexesOf', () => {
  it('finds each start without overlapping', () => {
    expect(indexesOf('aaaa', 'aa')).toEqual([0, 2])
    expect(indexesOf('dark mode, dark theme', 'dark')).toEqual([0, 11])
  })

  it('finds nothing for an empty needle rather than looping', () => {
    expect(indexesOf('dark', '')).toEqual([])
  })

  it('finds nothing when the needle is absent', () => {
    expect(indexesOf('light', 'dark')).toEqual([])
  })
})
