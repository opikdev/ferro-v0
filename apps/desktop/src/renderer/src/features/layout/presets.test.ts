import { describe, expect, it } from 'vitest'

import { createLayout, openTab, openThread, stripOf } from './layout'
import { applyPreset } from './presets'
import { cardId, cardIds } from './tree'

const kinds = (layout: ReturnType<typeof createLayout>) =>
  cardIds(layout.tree.root).map((card) =>
    stripOf(layout, card)?.tabs.map((tab) => tab.kind ?? 'picker'),
  )

describe('applyPreset', () => {
  it('puts the thread beside its changes', () => {
    const layout = applyPreset(openThread(createLayout(), 'a'), 'review')

    expect(kinds(layout)).toEqual([['thread'], ['changes']])
    expect(layout.tree.root).toMatchObject({ kind: 'split', axis: 'row' })
  })

  it('stacks the second kind under the first', () => {
    const layout = applyPreset(openThread(createLayout(), 'a'), 'dev')

    expect(kinds(layout)).toEqual([['thread'], ['preview'], ['shell']])
    expect(layout.tree.root).toMatchObject({
      children: [{ kind: 'card' }, { kind: 'split', axis: 'column' }],
    })
  })

  it('keeps every tab, moving one of a wanted kind to its card', () => {
    const before = openTab(
      openTab(openThread(createLayout(), 'a'), cardId(0), { kind: 'shell', ref: 'follow' }),
      cardId(0),
      { kind: 'files', ref: 'follow' },
    )
    const layout = applyPreset(before, 'ship')

    expect(kinds(layout)).toEqual([['thread', 'files'], ['changes'], ['shell']])
    expect(stripOf(layout, cardId(2))?.tabs[0]?.id).toBe(1)
    expect(stripOf(layout, cardId(0))?.active).toBe(0)
  })
})
