import { describe, expect, it, vi } from 'vitest'

import { notesText, pendingFor } from './whats-new'

vi.mock('electron', () => ({ app: {} }))

describe('notesText', () => {
  it('reads a release written in HTML as plain text', () => {
    expect(
      notesText('<h2>New</h2><ul><li>Mute for an hour</li><li>Fixes &amp; more</li></ul>'),
    ).toBe('New\n• Mute for an hour\n• Fixes & more')
  })

  it('joins the notes of every version skipped, and has none to give for none', () => {
    expect(
      notesText([
        { version: '1.6.0', note: 'Board keys' },
        { version: '1.5.0', note: null },
      ]),
    ).toBe('Board keys')
    expect(notesText(null)).toBe('')
  })
})

describe('pendingFor', () => {
  it('tells only about the version running now', () => {
    const saved = { version: '1.6.0', notes: 'Board keys' }
    expect(pendingFor(saved, '1.6.0')).toEqual(saved)
    expect(pendingFor(saved, '1.5.0')).toBeNull()
    expect(pendingFor('nonsense', '1.6.0')).toBeNull()
  })
})
