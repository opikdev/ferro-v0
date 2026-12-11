import { describe, expect, it } from 'vitest'

import { layoutFrames } from './rects'
import { cardId, type LayoutNode } from './tree'

const card = (id: number): LayoutNode => ({ kind: 'card', id: cardId(id) })
const rest = { hidden: null, maximized: null }

// Card 0 on the left; cards 1 over 2 on the right.
const TREE: LayoutNode = {
  kind: 'split',
  axis: 'row',
  children: [
    card(0),
    { kind: 'split', axis: 'column', children: [card(1), card(2)], sizes: [0.25, 0.75] },
  ],
  sizes: [0.5, 0.5],
}

describe('layout frames', () => {
  it('places nested cards as boxes of the whole', () => {
    const { cards } = layoutFrames(TREE, rest)

    expect(cards).toEqual([
      { card: 0, rect: { x: 0, y: 0, w: 0.5, h: 1 }, shown: true },
      { card: 1, rect: { x: 0.5, y: 0, w: 0.5, h: 0.25 }, shown: true },
      { card: 2, rect: { x: 0.5, y: 0.25, w: 0.5, h: 0.75 }, shown: true },
    ])
  })

  it('puts a divider between each pair of neighbours', () => {
    const { gutters } = layoutFrames(TREE, rest)

    expect(gutters.map(({ path, divider, axis, at }) => ({ path, divider, axis, at }))).toEqual([
      { path: [], divider: 0, axis: 'row', at: 0.5 },
      { path: [1], divider: 0, axis: 'column', at: 0.25 },
    ])
  })

  it('fills the space with a maximized card and hides the rest', () => {
    const { cards, gutters } = layoutFrames(TREE, { ...rest, maximized: cardId(1) })

    expect(cards).toEqual([
      { card: 0, rect: { x: 0, y: 0, w: 0, h: 1 }, shown: false },
      { card: 1, rect: { x: 0, y: 0, w: 1, h: 1 }, shown: true },
      { card: 2, rect: { x: 0, y: 1, w: 1, h: 0 }, shown: false },
    ])
    expect(gutters.every((gutter) => !gutter.shown)).toBe(true)
  })
})
