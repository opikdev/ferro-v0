import { describe, expect, it } from 'vitest'

import {
  createLayout,
  moveThreadCard,
  openThread,
  showTool,
  splitCard,
  THREAD_CARD,
  toolsAt,
} from './columns'
import { columnView, columnWidths, fitShares, fitsNewCard, TWO_COLUMNS_PX } from './room'
import { cardId, cardIds } from './tree'

const HEIGHT = 800

function withTools(...kinds: ('changes' | 'shell' | 'files')[]) {
  let layout = openThread(createLayout(), 'a')
  for (const kind of kinds) layout = showTool(layout, 0, kind, 'card')
  return toolsAt(layout, 0)
}

describe('columnView', () => {
  it('draws every card that fits beside the thread', () => {
    const view = columnView(withTools('changes', 'shell'), 1200)

    expect(cardIds(view.root)).toEqual([0, 1, 2])
    expect(view.folded.size).toBe(0)
    expect(view.sheet).toBeNull()
  })

  it('folds cards that do not fit onto the last card that does', () => {
    const view = columnView(withTools('changes', 'shell'), 900)

    expect(cardIds(view.root)).toEqual([0, 1])
    expect(view.strips[cardId(1)]?.tabs.map((tab) => tab.kind)).toEqual(['changes', 'shell'])
    expect([...view.folded]).toEqual([2])
  })

  it('puts every tool in a sheet when none fits beside the thread', () => {
    const view = columnView(withTools('changes', 'shell'), 700)

    expect(cardIds(view.root)).toEqual([0])
    expect(view.sheet?.tabs.map((tab) => tab.kind)).toEqual(['changes', 'shell'])
  })

  it('keeps a card under the thread when the ones beside it go to the sheet', () => {
    const layout = showTool(openThread(createLayout(), 'a'), 0, 'changes', 'card')
    const view = columnView(toolsAt(splitCard(layout, 0, THREAD_CARD, 'column'), 0), 700)

    expect(cardIds(view.root)).toEqual([0, 2])
    expect(view.strips[cardId(2)]?.tabs.map((tab) => tab.kind)).toEqual([null])
    expect(view.sheet?.tabs.map((tab) => tab.kind)).toEqual(['changes'])
  })

  it('keeps the thread readable wherever it sits, folding the others in order', () => {
    const layout = showTool(
      showTool(openThread(createLayout(), 'a'), 0, 'changes', 'card'),
      0,
      'shell',
      'card',
    )
    const middle = moveThreadCard(layout, 0, cardId(1), 'row', 'after')
    const view = columnView(toolsAt(middle, 0), 900)

    expect(cardIds(view.root)).toEqual([1, 0])
    expect(view.strips[cardId(1)]?.tabs.map((tab) => tab.kind)).toEqual(['changes', 'shell'])
  })

  it('keeps the thread readable however the shares were dragged', () => {
    const [thread] = fitShares([0.1, 0.9], [420, 300], 1006)

    expect(thread).toBeCloseTo(0.42)
  })
})

describe('fitsNewCard', () => {
  it('opens a new card only where it keeps its readable width', () => {
    const tools = withTools('changes')

    expect(fitsNewCard(tools, 'shell', 1192)).toBe(true)
    expect(fitsNewCard(tools, 'shell', 1191)).toBe(false)
    expect(fitsNewCard(tools, 'shell', null)).toBe(true)
  })
})

describe('columnWidths', () => {
  const two = openThread(openThread(createLayout(), 'a'), 'b', 'beside')

  it('splits the width between two columns that fit', () => {
    const { widths, shown } = columnWidths(two, { width: 1006, height: HEIGHT })

    expect(widths).toEqual([500, 500])
    expect(shown).toEqual([true, true])
  })

  it('shows only the focused column when two do not fit, at its full width', () => {
    const narrow = { width: TWO_COLUMNS_PX - 1, height: HEIGHT }
    const { widths, shown } = columnWidths(two, narrow)

    expect(widths).toEqual([narrow.width, narrow.width])
    expect(shown).toEqual([false, true])
  })
})
