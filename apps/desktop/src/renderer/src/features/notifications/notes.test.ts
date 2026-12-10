import type { Line, Thread } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import { noteFor } from './notes'

function thread(state: Thread['state'], line: Partial<Line> | null = null): Thread {
  return {
    state,
    line: line && {
      workflow: 'ship',
      stage: 'build',
      gate: null,
      rounds: 0,
      pr: null,
      mergeWhenGreen: false,
      ...line,
    },
  } as Thread
}

describe('noteFor', () => {
  it('says what a thread waits for once it starts waiting', () => {
    expect(noteFor('running', thread('needsYou'))).toEqual({
      kind: 'asks',
      text: 'Waiting for your answer',
    })
    expect(noteFor('running', thread('needsYou', { gate: { type: 'merge' } }))).toEqual({
      kind: 'ready',
      text: 'Ready to merge',
    })
    expect(noteFor('needsYou', thread('needsYou'))).toBeNull()
  })

  it('tells a spent budget apart from other stops', () => {
    const budget = thread('needsYou', {
      gate: { type: 'stuck', reason: "Today's budget is spent, so Ferro stopped here." },
    })
    const rounds = thread('needsYou', {
      gate: { type: 'stuck', reason: 'The checks still fail after 2 fix rounds.' },
    })

    expect(noteFor('running', budget)?.kind).toBe('budget')
    expect(noteFor('running', rounds)).toEqual({
      kind: 'stopped',
      text: 'The checks still fail after 2 fix rounds.',
    })
  })

  it('counts a finish only when a turn ends with nothing left on a line', () => {
    expect(noteFor('running', thread('idle'))?.text).toBe('Finished')
    expect(noteFor('running', thread('idle', { stage: 'done' }))?.text).toBe('Merged')
    expect(noteFor('running', thread('idle', { stage: 'merge' }))).toBeNull()
    expect(noteFor('needsYou', thread('idle'))).toBeNull()
    expect(noteFor(undefined, thread('needsYou'))).toBeNull()
  })
})
