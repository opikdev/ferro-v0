import { describe, expect, it } from 'vitest'

import { neighbour } from './spatial'
import { cardId, type LayoutNode } from './tree'

const card = (id: number): LayoutNode => ({ kind: 'card', id: cardId(id) })

// 0 on the left; 1 over 2 on the right.
const TREE: LayoutNode = {
  kind: 'split',
  axis: 'row',
  children: [
    card(0),
    { kind: 'split', axis: 'column', children: [card(1), card(2)], sizes: [0.4, 0.6] },
  ],
  sizes: [0.5, 0.5],
}

describe('neighbour', () => {
  it('finds the card beside, above or below', () => {
    expect(neighbour(TREE, cardId(1), 'left')).toBe(0)
    expect(neighbour(TREE, cardId(1), 'down')).toBe(2)
    expect(neighbour(TREE, cardId(2), 'up')).toBe(1)
  })

  it('picks the card whose middle lines up best when several touch', () => {
    expect(neighbour(TREE, cardId(0), 'right')).toBe(2)
  })

  it('finds nothing past the edge', () => {
    expect(neighbour(TREE, cardId(0), 'left')).toBeUndefined()
    expect(neighbour(TREE, cardId(1), 'up')).toBeUndefined()
  })
})
