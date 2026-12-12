import { describe, expect, it } from 'vitest'

import {
  appendCard,
  canSplit,
  cardId,
  cardIds,
  closeCard,
  createTree,
  type CardTree,
  evenDivider,
  type LayoutNode,
  moveDivider,
  splitCard,
  swapCards,
} from './tree'

const card = (id: number): LayoutNode => ({ kind: 'card', id: cardId(id) })

function splits(tree: CardTree, ...steps: [number, 'row' | 'column'][]): CardTree {
  return steps.reduce((current, [target, axis]) => {
    const result = splitCard(current, cardId(target), axis)
    if (!result) throw new Error(`card ${target} cannot split along ${axis}`)
    return result.tree
  }, tree)
}

const approx = (sizes: number[]) => sizes.map((size) => expect.closeTo(size, 6))

function rootSizes(tree: CardTree): readonly number[] {
  return tree.root.kind === 'split' ? tree.root.sizes : []
}

describe('card tree', () => {
  it('starts with one card', () => {
    expect(createTree().root).toEqual(card(0))
  })

  it('wraps a lone card when it splits', () => {
    const result = splitCard(createTree(), cardId(0), 'row')

    expect(result?.card).toBe(1)
    expect(result?.tree.root).toEqual({
      kind: 'split',
      axis: 'row',
      children: [card(0), card(1)],
      sizes: [0.5, 0.5],
    })
  })

  it('adds a sibling after the target when splitting along the same axis', () => {
    const tree = splits(createTree(), [0, 'row'], [0, 'row'])

    expect(tree.root).toEqual({
      kind: 'split',
      axis: 'row',
      children: [card(0), card(2), card(1)],
      sizes: [0.25, 0.25, 0.5],
    })
  })

  it('nests when splitting across axes', () => {
    const tree = splits(createTree(), [0, 'row'], [1, 'column'])

    expect(tree.root).toEqual({
      kind: 'split',
      axis: 'row',
      children: [
        card(0),
        { kind: 'split', axis: 'column', children: [card(1), card(2)], sizes: [0.5, 0.5] },
      ],
      sizes: [0.5, 0.5],
    })
  })

  it('does not split a missing card', () => {
    expect(splitCard(createTree(), cardId(7), 'row')).toBeUndefined()
    expect(canSplit(createTree(), cardId(7))).toBe(false)
  })

  it('nests as deep as the space allows', () => {
    const tree = splits(createTree(), [0, 'row'], [1, 'column'], [2, 'row'], [3, 'column'])

    expect(canSplit(tree, cardId(4))).toBe(true)
  })

  it('appends a card at the end of the row with an even share', () => {
    const one = appendCard(createTree())
    expect(one.card).toBe(1)
    expect(one.tree.root).toEqual({
      kind: 'split',
      axis: 'row',
      children: [card(0), card(1)],
      sizes: [0.5, 0.5],
    })

    const two = appendCard(one.tree)
    expect(two.tree.root).toEqual({
      kind: 'split',
      axis: 'row',
      children: [card(0), card(1), card(2)],
      sizes: [1 / 3, 1 / 3, 1 / 3],
    })
  })

  it('keeps proportions when appending after a resize', () => {
    const resized = moveDivider(appendCard(createTree()).tree, [], 0, 0.75, 0.1)
    const { tree } = appendCard(resized)
    expect(tree.root.kind === 'split' && tree.root.sizes).toEqual([0.5, 1 / 6, 1 / 3])
  })

  it('lists cards in layout order', () => {
    const tree = splits(createTree(), [0, 'row'], [0, 'column'])

    expect(cardIds(tree.root)).toEqual([0, 2, 1])
  })

  it('collapses a split left with one child when a card closes', () => {
    const tree = splits(createTree(), [0, 'row'], [1, 'column'])

    const closed = closeCard(tree, cardId(2))

    expect(closed?.root).toEqual({
      kind: 'split',
      axis: 'row',
      children: [card(0), card(1)],
      sizes: [0.5, 0.5],
    })
    expect(closed && closeCard(closed, cardId(0))?.root).toEqual(card(1))
  })

  it('gives a closed card its share to the card before it, or after it when first', () => {
    const tree = splits(createTree(), [0, 'row'], [1, 'row'])

    expect(rootSizes(closeCard(tree, cardId(2)) ?? tree)).toEqual([0.5, 0.5])
    expect(rootSizes(closeCard(tree, cardId(0)) ?? tree)).toEqual([0.75, 0.25])
  })

  it('keeps the last card', () => {
    expect(closeCard(createTree(), cardId(0))).toBeUndefined()
  })

  it('resizes the pair beside a divider and keeps both at least the minimum', () => {
    const tree = splits(createTree(), [0, 'row'])

    expect(rootSizes(moveDivider(tree, [], 0, 0.3, 0.1))).toEqual(approx([0.3, 0.7]))
    expect(rootSizes(moveDivider(tree, [], 0, 0.95, 0.2))).toEqual(approx([0.8, 0.2]))
    expect(rootSizes(moveDivider(tree, [], 0, -1, 0.2))).toEqual(approx([0.2, 0.8]))
  })

  it('evens only the pair beside a divider', () => {
    const tree = moveDivider(splits(createTree(), [0, 'row'], [1, 'row']), [], 1, 0.6, 0.1)
    expect(rootSizes(tree)).toEqual(approx([0.5, 0.1, 0.4]))

    expect(rootSizes(evenDivider(tree, [], 1))).toEqual(approx([0.5, 0.25, 0.25]))
  })

  it('reaches a nested split', () => {
    const tree = moveDivider(splits(createTree(), [0, 'row'], [1, 'column']), [1], 0, 0.25, 0.1)

    expect(tree.root.kind === 'split' && tree.root.children[1]).toMatchObject({
      sizes: [0.25, 0.75],
    })
  })

  it('ignores a missing split or divider', () => {
    const tree = splits(createTree(), [0, 'row'])

    for (const [path, divider] of [
      [[0], 0],
      [[], 1],
      [[5], 0],
    ] as const) {
      expect(moveDivider(tree, path, divider, 0.3, 0.1)).toBe(tree)
    }
  })

  it('swaps two cards across splits', () => {
    const tree = splits(createTree(), [0, 'row'], [1, 'column'])

    expect(cardIds(swapCards(tree, cardId(0), cardId(2)).root)).toEqual([2, 1, 0])
  })

  it('ignores a swap of missing or identical cards', () => {
    const tree = splits(createTree(), [0, 'row'])

    expect(swapCards(tree, cardId(0), cardId(7))).toBe(tree)
    expect(swapCards(tree, cardId(1), cardId(1))).toBe(tree)
  })
})
