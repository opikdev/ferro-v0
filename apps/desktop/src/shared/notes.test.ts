import type { Line, Thread } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import { budgetNote, DEFAULT_PREFS, isMuted, noteFor, readPrefs } from './notes'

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

describe('readPrefs', () => {
  it('keeps what the user chose and fills the rest with defaults', () => {
    expect(readPrefs({ delivery: { asks: 'off', ready: 'loud' }, tone: 'Pop' })).toEqual({
      delivery: {
        asks: 'off',
        ready: 'banner',
        stopped: 'banner',
        budget: 'banner',
        finished: 'inApp',
      },
      tone: 'Pop',
      mutedUntil: null,
    })
  })

  it('falls back to the defaults for a damaged file', () => {
    expect(readPrefs('nonsense')).toEqual(DEFAULT_PREFS)
    expect(readPrefs({ delivery: null, tone: 'Bell' })).toEqual(DEFAULT_PREFS)
  })
})

describe('isMuted', () => {
  it('mutes until the time chosen, and a damaged time mutes nothing', () => {
    const muted = readPrefs({ mutedUntil: 1000 })
    expect(isMuted(muted, 999)).toBe(true)
    expect(isMuted(muted, 1000)).toBe(false)
    expect(isMuted(readPrefs({ mutedUntil: 'soon' }), 0)).toBe(false)
  })
})

describe('budgetNote', () => {
  it("names today's cap or the thread whose cap it is", () => {
    expect(budgetNote({ thread: null, percent: 82 })).toEqual({
      title: "Today's budget",
      text: '82% of it is spent',
    })
    expect(budgetNote({ thread: 't-1', percent: 90 }, 'Fix the typo')).toEqual({
      title: 'Fix the typo',
      text: '90% of its budget is spent',
    })
  })
})
