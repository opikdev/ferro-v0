import { EditorSelection, EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'

import { difference } from './code-view'
import { selectedLines } from './picked-lines'

const DOC = 'one\ntwo\nthree\nfour'

function selecting(anchor: number, head: number) {
  return EditorState.create({ doc: DOC, selection: EditorSelection.single(anchor, head) })
}

describe('selectedLines', () => {
  it('picks the lines a selection covers, either way round', () => {
    expect(selectedLines(selecting(1, 9))).toEqual({ start: 1, end: 3 })
    expect(selectedLines(selecting(9, 1))).toEqual({ start: 1, end: 3 })
  })

  it('leaves out a last line the selection only reaches the start of', () => {
    // From "one" through the newline before "three".
    expect(selectedLines(selecting(0, 8))).toEqual({ start: 1, end: 2 })
  })

  it('picks nothing for a bare cursor', () => {
    expect(selectedLines(selecting(5, 5))).toBeNull()
  })
})

describe('difference', () => {
  it('replaces only what changed', () => {
    expect(difference('let a = 1\nlet b = 2', 'let a = 1\nlet b = 3')).toEqual({
      from: 18,
      to: 19,
      insert: '3',
    })
    expect(difference('ab', 'aXb')).toEqual({ from: 1, to: 1, insert: 'X' })
    expect(difference('abc', 'ac')).toEqual({ from: 1, to: 2, insert: '' })
  })
})
