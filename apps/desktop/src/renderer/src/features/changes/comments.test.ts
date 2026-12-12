import { describe, expect, it } from 'vitest'

import { type LineComment, withComments } from './comments'

const COMMENT: LineComment = {
  id: '1',
  path: 'src/calc.py',
  line: 5,
  side: 'new',
  code: '    return a - b',
  text: 'Handle floats too. ',
}

describe('withComments', () => {
  it('leaves a message without comments as it is', () => {
    expect(withComments('Thanks', [])).toBe('Thanks')
  })

  it('sends comments alone as a request to address them', () => {
    expect(withComments('', [COMMENT])).toBe(
      'Please address my review comments:\n\nsrc/calc.py:5\n> return a - b\nHandle floats too.',
    )
  })

  it('adds comments after the message and marks removed lines', () => {
    expect(withComments('Also rename it.', [{ ...COMMENT, side: 'old', line: 9 }])).toBe(
      'Also rename it.\n\nReview comments:\n\nsrc/calc.py:9 (removed line)\n> return a - b\nHandle floats too.',
    )
  })

  it('sends picked code after the message, fenced, with its line range', () => {
    const picked: LineComment = { ...COMMENT, line: 3, endLine: 4, code: 'a\nb', text: '' }
    expect(withComments('Why so slow?', [picked, COMMENT])).toBe(
      'Why so slow?\n\nReview comments:\n\nsrc/calc.py:5\n> return a - b\nHandle floats too.' +
        '\n\nThe code I mean:\n\nsrc/calc.py:3-4\n```\na\nb\n```',
    )
  })

  it('sends a comment on the whole file with its path alone', () => {
    const { line: _line, ...onFile } = { ...COMMENT, code: '', text: 'Split this file.' }
    expect(withComments('', [onFile])).toBe(
      'Please address my review comments:\n\nsrc/calc.py (the whole file)\nSplit this file.',
    )
  })
})
