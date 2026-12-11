import { describe, expect, it } from 'vitest'

import { createLayout, openThread, splitCard } from './layout'
import { canSplitCard } from './room'
import { cardId } from './tree'

const first = cardId(0)

describe('canSplitCard', () => {
  it('splits a thread card only when both halves keep room to read', () => {
    const layout = openThread(createLayout(), 'a')

    expect(canSplitCard(layout, first, 'row', { width: 700, height: 600 })).toBe(true)
    expect(canSplitCard(layout, first, 'row', { width: 600, height: 600 })).toBe(false)
    expect(canSplitCard(layout, first, 'column', { width: 600, height: 400 })).toBe(false)
    expect(canSplitCard(layout, first, 'column', { width: 600, height: 420 })).toBe(true)
  })

  it('lets smaller kinds split tighter', () => {
    const layout = splitCard(createLayout(), first, 'row')

    expect(canSplitCard(layout, cardId(1), 'row', { width: 1000, height: 600 })).toBe(true)
    expect(canSplitCard(layout, cardId(1), 'row', { width: 900, height: 600 })).toBe(false)
  })

  it('counts only cards before the workspace is measured', () => {
    expect(canSplitCard(createLayout(), first, 'row', null)).toBe(true)
    expect(canSplitCard(createLayout(), cardId(7), 'row', null)).toBe(false)
  })
})
