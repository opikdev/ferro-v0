import { describe, expect, it } from 'vitest'

import {
  canCloseCard,
  chooseKind,
  closeCard,
  closeTab,
  createLayout,
  type Layout,
  moveTab,
  openTab,
  showKind,
  splitCard,
  stripOf,
  toggleMaximized,
} from './layout'
import { activeTab, tabId } from './tabs'
import { type CardId, cardId, cardIds } from './tree'

const first = cardId(0)
const second = cardId(1)

const tabsOf = (layout: Layout, card: CardId) =>
  stripOf(layout, card)?.tabs.map((tab) => [tab.id, tab.kind])

describe('layout', () => {
  it('starts with one card showing the thread', () => {
    expect(tabsOf(createLayout(), first)).toEqual([[0, 'thread']])
  })

  it('gives a new card a picker tab', () => {
    const layout = splitCard(createLayout(), first, 'row')

    expect(tabsOf(layout, second)).toEqual([[1, null]])
  })

  it('closes a card when its last tab closes, but never the only card', () => {
    const split = splitCard(createLayout(), first, 'row')

    const closed = closeTab(split, second, tabId(1))
    const kept = closeTab(createLayout(), first, tabId(0))

    expect(cardIds(closed.tree.root)).toEqual([first])
    expect(stripOf(closed, second)).toBeUndefined()
    expect(tabsOf(kept, first)).toEqual([[0, 'thread']])
  })

  it('keeps the last thread tab open, and the card holding it', () => {
    const layout = openTab(splitCard(createLayout(), first, 'row'), first)

    expect(closeTab(layout, first, tabId(0))).toBe(layout)
    expect(canCloseCard(layout, first)).toBe(false)
    expect(canCloseCard(layout, second)).toBe(true)
  })

  it('closes a thread tab while another one stays', () => {
    const twoThreads = chooseKind(
      splitCard(createLayout(), first, 'row'),
      second,
      tabId(1),
      'thread',
    )

    const closed = closeTab(twoThreads, second, tabId(1))

    expect(cardIds(closed.tree.root)).toEqual([first])
    expect(closeTab(closed, first, tabId(0))).toBe(closed)
  })

  it('moves a tab to another card and closes the card it emptied', () => {
    const layout = moveTab(splitCard(createLayout(), first, 'row'), tabId(1), first, 0)

    expect(tabsOf(layout, first)).toEqual([
      [1, null],
      [0, 'thread'],
    ])
    expect(cardIds(layout.tree.root)).toEqual([first])
  })

  it('moves a tab to another card and keeps the card it left when tabs remain', () => {
    const layout = moveTab(
      openTab(splitCard(createLayout(), first, 'row'), first),
      tabId(0),
      second,
      1,
    )

    expect(tabsOf(layout, first)).toEqual([[2, null]])
    expect(tabsOf(layout, second)).toEqual([
      [1, null],
      [0, 'thread'],
    ])
  })

  it('reorders within a card', () => {
    const layout = moveTab(openTab(createLayout(), first), tabId(1), first, 0)

    expect(tabsOf(layout, first)?.map(([id]) => id)).toEqual([1, 0])
  })

  it('sets the kind a picker tab becomes', () => {
    const layout = chooseKind(openTab(createLayout(), first), first, tabId(1), 'files')

    expect(tabsOf(layout, first)).toEqual([
      [0, 'thread'],
      [1, 'files'],
    ])
  })

  it('maximizes any card, a lone one too, and forgets a closed card', () => {
    expect(toggleMaximized(createLayout(), first).maximized).toBe(first)

    const maximized = toggleMaximized(splitCard(createLayout(), first, 'row'), second)
    expect(maximized.maximized).toBe(second)
    expect(closeCard(maximized, second).maximized).toBeNull()
    expect(toggleMaximized(maximized, second).maximized).toBeNull()
  })
})

describe('showKind', () => {
  it('opens a card beside the one that asked, and reuses it the next time', () => {
    const opened = showKind(createLayout(), first, 'files')

    expect(opened.card).toBe(second)
    expect(tabsOf(opened.layout, second)).toEqual([[1, 'files']])
    expect(showKind(opened.layout, first, 'files')).toEqual(opened)
  })

  it('brings a background tab of that kind forward rather than opening another', () => {
    const split = chooseKind(splitCard(createLayout(), first, 'row'), second, tabId(1), 'files')
    const behind = chooseKind(openTab(split, second), second, tabId(2), 'shell')
    const shown = showKind(behind, first, 'files')

    expect(shown.card).toBe(second)
    const strip = stripOf(shown.layout, second)

    expect(strip && activeTab(strip).kind).toBe('files')
    expect(strip?.tabs).toHaveLength(2)
  })
})
