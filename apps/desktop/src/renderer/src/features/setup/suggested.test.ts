import { describe, expect, it } from 'vitest'

import { sessionsLabel } from './suggested'

describe('suggested projects', () => {
  it('says one session or many', () => {
    expect(sessionsLabel(1)).toBe('1 session')
    expect(sessionsLabel(41)).toBe('41 sessions')
  })
})
