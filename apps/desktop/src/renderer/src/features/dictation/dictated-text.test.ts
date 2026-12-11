import { describe, expect, it } from 'vitest'

import { placeDictated } from './dictated-text'

describe('placeDictated', () => {
  it('fills an empty box with what was heard', () => {
    expect(placeDictated({ before: '', after: '' }, 'Fix the build.')).toEqual({
      text: 'Fix the build.',
      caret: 14,
    })
  })

  it('keeps words apart where the caret sat between them', () => {
    expect(placeDictated({ before: 'Look at', after: 'please' }, 'the tests')).toEqual({
      text: 'Look at the tests please',
      caret: 17,
    })
  })

  it('adds no space where one is already there', () => {
    expect(placeDictated({ before: 'Look at ', after: '\nthanks' }, 'the tests').text).toBe(
      'Look at the tests\nthanks',
    )
  })

  it('leaves the text as it was while nothing is heard', () => {
    expect(placeDictated({ before: 'Look at', after: 'please' }, '')).toEqual({
      text: 'Look atplease',
      caret: 7,
    })
  })
})
