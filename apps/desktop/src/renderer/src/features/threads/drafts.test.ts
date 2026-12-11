import { expect, test } from 'vitest'

import { clearDraft, fresh, recalled, setDraft, setDraftAttachments, useDrafts } from './drafts'

const DAY = 24 * 60 * 60 * 1000

test('history skips blanks and repeats in a row, newest first', () => {
  expect(recalled(['fix it', 'fix it ', '  ', 'add tests', 'fix it'])).toEqual([
    'fix it',
    'add tests',
    'fix it',
  ])
})

test('history keeps the newest twenty', () => {
  const prompts = Array.from({ length: 25 }, (_, index) => `prompt ${index}`)
  expect(recalled(prompts)).toHaveLength(20)
  expect(recalled(prompts).at(-1)).toBe('prompt 19')
})

test('a draft untouched for thirty days is let go', () => {
  const now = 100 * DAY
  expect(
    fresh(
      {
        new: { text: 'recent', updatedAt: now - DAY },
        'thread:old': { text: 'stale', updatedAt: now - 31 * DAY },
      },
      now,
    ),
  ).toEqual({ new: { text: 'recent', updatedAt: now - DAY } })
})

test('a draft keeps its files without words, and goes once both are cleared', () => {
  const file = { id: 'a-1', name: 'shot.png', path: '/k/shot.png', size: 3 }
  setDraftAttachments('new', [file])
  expect(useDrafts.getState().drafts.new).toMatchObject({ text: '', attachments: [file] })
  setDraft('new', 'Fix this')
  expect(useDrafts.getState().drafts.new).toMatchObject({ text: 'Fix this', attachments: [file] })
  setDraft('new', '')
  expect(useDrafts.getState().drafts.new?.attachments).toEqual([file])
  clearDraft('new')
  expect(useDrafts.getState().drafts.new).toBeUndefined()
})
