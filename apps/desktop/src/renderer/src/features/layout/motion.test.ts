import { describe, expect, it } from 'vitest'

import { splitFrame } from './motion'
import { cardId, type LayoutNode } from './tree'

const card = (id: number): LayoutNode => ({ kind: 'card', id: cardId(id) })
const row = (sizes: number[], ...children: LayoutNode[]) =>
  ({ kind: 'split', axis: 'row', children, sizes }) as const
const rest = { hidden: null, maximized: null }

describe('split frame', () => {
  it('draws the tree as it is at rest', () => {
    expect(splitFrame(row([0.4, 0.6], card(0), card(1)), rest)).toEqual({
      grows: [0.4, 0.6],
      shown: [true, true],
      gaps: [true],
    })
  })

  it('hands a hidden card’s share to the card before it only', () => {
    const frame = splitFrame(row([0.2, 0.3, 0.5], card(0), card(1), card(2)), {
      ...rest,
      hidden: cardId(2),
    })

    expect(frame).toEqual({ grows: [0.2, 0.8, 0], shown: [true, true, false], gaps: [true, false] })
  })

  it('hands a hidden first card’s share to the card after it', () => {
    const frame = splitFrame(row([0.2, 0.3, 0.5], card(0), card(1), card(2)), {
      ...rest,
      hidden: cardId(0),
    })

    expect(frame).toEqual({ grows: [0, 0.5, 0.5], shown: [false, true, true], gaps: [false, true] })
  })

  it('gives a maximized card’s branch the whole split and hides every divider', () => {
    const column = {
      kind: 'split',
      axis: 'column',
      children: [card(1), card(2)],
      sizes: [0.5, 0.5],
    } as const
    const pose = { ...rest, maximized: cardId(2) }

    expect(splitFrame(row([0.5, 0.5], card(0), column), pose)).toEqual({
      grows: [0, 1],
      shown: [false, true],
      gaps: [false],
    })
    expect(splitFrame(column, pose)).toEqual({ grows: [0, 1], shown: [false, true], gaps: [false] })
  })

  it('leaves a split without the maximized card as it is', () => {
    const frame = splitFrame(row([0.5, 0.5], card(0), card(1)), { ...rest, maximized: cardId(7) })

    expect(frame.grows).toEqual([0.5, 0.5])
  })
})
