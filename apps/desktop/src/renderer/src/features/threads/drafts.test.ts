import { expect, test } from 'vitest'

import { fresh, recalled } from './drafts'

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
