import type { EventBody, Item, ThreadEvent } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import {
  applyDelta,
  applyEvent,
  applyEvents,
  conversationText,
  EMPTY_TRANSCRIPT,
  landmarks,
  steerParts,
  type Transcript,
} from './transcript'

const THREAD = 'thread-1'
const TURN = 'turn-1'

function event(seq: number, body: EventBody): ThreadEvent {
  return { thread: THREAD, seq, at: 1000 + seq, body }
}

function reply(text: string, status: Item['status'] = 'running'): Item {
  return { id: 'm1:0', status, kind: { type: 'assistantMessage', text } }
}

function fold(events: ThreadEvent[]): Transcript {
  const applied = applyEvents(EMPTY_TRANSCRIPT, events)
  if (typeof applied === 'string') throw new Error(`expected a transcript, got ${applied}`)
  return applied.transcript
}

const started = event(1, { type: 'turnStarted', turn: TURN, prompt: 'Say hi', source: 'user' })

describe('applyEvent', () => {
  it('folds a turn: its prompt, items updated in place, and its end', () => {
    const transcript = fold([
      started,
      event(2, { type: 'item', turn: TURN, item: reply('') }),
      event(3, { type: 'item', turn: TURN, item: reply('hi there', 'done') }),
      event(4, { type: 'context', usage: { used: 100, window: 1000 } }),
      event(5, { type: 'turnEnded', turn: TURN, status: 'completed', error: null }),
    ])

    expect(transcript).toEqual({
      seq: 5,
      context: { used: 100, window: 1000 },
      setup: null,
      fork: null,
      turns: [
        {
          id: TURN,
          prompt: 'Say hi',
          attachments: [],
          source: 'user',
          items: [reply('hi there', 'done')],
          steers: [],
          times: { 'm1:0': { start: 1002, end: 1003 } },
          status: 'completed',
          error: null,
          startedAt: 1001,
          endedAt: 1005,
          totals: { durationMs: 4, costMicros: null, model: null },
          setup: null,
          after: [],
        },
      ],
    })
  })

  it('shows the worktree setup with the first turn, which starts after it', () => {
    const result = { name: 'setup', command: 'pnpm i', passed: true, durationMs: 900, output: '' }
    const transcript = fold([
      event(1, { type: 'setupRan', result }),
      event(2, { type: 'turnStarted', turn: TURN, prompt: 'Go', source: 'user' }),
    ])
    expect(transcript.setup).toBeNull()
    expect(transcript.turns[0]?.setup).toEqual({ type: 'setupRan', result, at: 1001 })
  })

  it('keeps what the line did after a turn with that turn', () => {
    const checks = {
      type: 'checksRan',
      round: 0,
      results: [
        { name: 'test', command: 'pnpm test', passed: false, durationMs: 1200, output: 'x' },
      ],
    } satisfies EventBody
    const fix = { type: 'turnStarted', turn: 'turn-2', prompt: 'Fix it', source: 'checks' } as const
    const transcript = fold([
      started,
      event(2, { type: 'turnEnded', turn: TURN, status: 'completed', error: null }),
      event(3, checks),
      event(4, fix),
      event(5, { type: 'merged', into: 'main' }),
    ])

    expect(transcript.turns.map((turn) => [turn.source, turn.after])).toEqual([
      ['user', [{ ...checks, at: 1003 }]],
      ['checks', [{ type: 'merged', into: 'main', at: 1005 }]],
    ])
  })

  it('ignores an event it has seen and reports one that skips ahead', () => {
    const transcript = fold([started])

    expect(applyEvent(transcript, started)).toBe('seen')
    expect(
      applyEvent(transcript, event(3, { type: 'context', usage: { used: 1, window: 2 } })),
    ).toBe('gap')
  })
})

const SHOT = { id: 'a-1', name: 'shot.png', path: '/k/shot.png', size: 3 }

function steer(before: number) {
  return { prompt: `at ${before}`, attachments: [], at: 0, before }
}

describe('steered', () => {
  it('keeps where in the turn the message went in', () => {
    const transcript = fold([
      started,
      event(2, { type: 'item', turn: TURN, item: reply('Looking') }),
      event(3, {
        type: 'steered',
        turn: TURN,
        prompt: 'Also cover logging',
        attachments: [SHOT],
      }),
      event(4, { type: 'item', turn: TURN, item: { ...reply('Done'), id: 'm2:0' } }),
    ])
    expect(transcript.turns[0]?.steers).toEqual([
      { prompt: 'Also cover logging', attachments: [SHOT], at: 1003, before: 1 },
    ])
    expect(transcript.turns[0]?.items).toHaveLength(2)
  })

  it('splits the turn where each message went in', () => {
    const items = ['a', 'b', 'c'].map((id) => Object.assign(reply(id), { id }))
    expect(
      steerParts({ items, steers: [steer(1), steer(1)] }).map((part) => [
        part.steer?.prompt ?? null,
        part.items.map((item) => item.id),
      ]),
    ).toEqual([
      [null, ['a']],
      ['at 1', []],
      ['at 1', ['b', 'c']],
    ])
    expect(steerParts({ items, steers: [] })).toEqual([{ steer: null, items }])
  })
})

describe('applyDelta', () => {
  it('streams text onto the matching message only', () => {
    const transcript = fold([started, event(2, { type: 'item', turn: TURN, item: reply('hi') })])

    const streamed = applyDelta(transcript, {
      thread: THREAD,
      turn: TURN,
      item: 'm1:0',
      text: ' there',
    })
    const elsewhere = applyDelta(transcript, {
      thread: THREAD,
      turn: TURN,
      item: 'm9:0',
      text: '!',
    })

    expect(streamed.turns[0]?.items).toEqual([reply('hi there')])
    expect(elsewhere).toEqual(transcript)
  })
})

describe('turn totals', () => {
  it('keeps what the agent reported over the time between the events', () => {
    const transcript = fold([
      started,
      event(2, {
        type: 'turnEnded',
        turn: TURN,
        status: 'completed',
        error: null,
        durationMs: 1200,
        costMicros: 40_000,
        model: 'claude-opus-5-5',
      }),
    ])

    expect(transcript.turns[0]?.totals).toEqual({
      durationMs: 1200,
      costMicros: 40_000,
      model: 'claude-opus-5-5',
    })
  })
})

describe('landmarks', () => {
  it('counts replies and finished turns, not empty replies or running turns', () => {
    const running = fold([started, event(2, { type: 'item', turn: TURN, item: reply('') })])
    const replied = fold([started, event(2, { type: 'item', turn: TURN, item: reply('hi') })])
    const ended = fold([
      started,
      event(2, { type: 'item', turn: TURN, item: reply('hi', 'done') }),
      event(3, { type: 'turnEnded', turn: TURN, status: 'completed', error: null }),
    ])

    expect([landmarks(running), landmarks(replied), landmarks(ended)]).toEqual([0, 1, 2])
  })
})

describe('conversationText', () => {
  it('keeps each prompt and its replies, and leaves out the steps between', () => {
    const read: Item = {
      id: 'r1',
      status: 'done',
      kind: { type: 'tool', kind: { type: 'read' }, target: 'a.ts' },
    }
    const transcript = fold([
      started,
      event(2, { type: 'item', turn: TURN, item: read }),
      event(3, { type: 'item', turn: TURN, item: reply('hi there', 'done') }),
      event(4, { type: 'turnEnded', turn: TURN, status: 'completed', error: null }),
      event(5, { type: 'turnStarted', turn: 'turn-2', prompt: 'Checks failed', source: 'checks' }),
    ])

    expect(conversationText(transcript, 'Claude')).toBe(
      '**You:** Say hi\n\n**Claude:** hi there\n\n---\n\n**Ferro:** Checks failed',
    )
  })
})

describe('turnsRewound', () => {
  it('drops the turn taken back and every later one, keeping those before', () => {
    const transcript = fold([
      started,
      event(2, { type: 'turnEnded', turn: TURN, status: 'completed', error: null }),
      event(3, { type: 'turnStarted', turn: 'turn-2', prompt: 'Make it blue', source: 'user' }),
      event(4, { type: 'turnEnded', turn: 'turn-2', status: 'completed', error: null }),
      event(5, { type: 'turnStarted', turn: 'turn-3', prompt: 'Darker', source: 'user' }),
      event(6, { type: 'turnsRewound', from: 'turn-2' }),
    ])

    expect(transcript.turns.map((turn) => turn.prompt)).toEqual(['Say hi'])
    expect(transcript.seq).toBe(6)
  })
})

describe('forked', () => {
  it('marks where a fork split off: after the last turn it copied', () => {
    const transcript = fold([
      started,
      event(2, { type: 'turnEnded', turn: TURN, status: 'completed', error: null }),
      event(3, { type: 'forked', from: 'thread-0', title: 'Say hi' }),
      event(4, { type: 'turnStarted', turn: 'turn-2', prompt: 'Now in blue', source: 'user' }),
    ])

    expect(transcript.fork).toEqual({ from: 'thread-0', title: 'Say hi', turn: TURN })
    expect(transcript.turns.map((turn) => turn.prompt)).toEqual(['Say hi', 'Now in blue'])
  })
})
