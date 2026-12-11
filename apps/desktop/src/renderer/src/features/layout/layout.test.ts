import type { ThreadId } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import {
  bindDraft,
  canCloseCard,
  closeCard,
  closeOtherTabs,
  closeTab,
  closeTabsAfter,
  createLayout,
  focusCard,
  type Layout,
  moveTab,
  moveTabBeside,
  newDraft,
  openTab,
  openThread,
  releaseThreads,
  setTab,
  showKind,
  splitCard,
  stripOf,
  toggleMaximized,
} from './layout'
import { activeTab, PICKER, type TabContent, tabId } from './tabs'
import { type CardId, cardId, cardIds } from './tree'

const thread = (id: ThreadId) => id
const A = thread('a')
const B = thread('b')
const C = thread('c')
const first = cardId(0)
const second = cardId(1)
const FILES: TabContent = { kind: 'files', ref: 'follow' }

/** Each tab of `card` as `[id, what it shows]`: a thread id, `follow:<kind>`, `draft` or `picker`. */
function tabsOf(layout: Layout, card: CardId) {
  return stripOf(layout, card)?.tabs.map((tab) => {
    if (tab.kind === null) return [tab.id, 'picker']
    if (tab.ref === null) return [tab.id, 'draft']
    if (tab.ref === 'follow') return [tab.id, `follow:${tab.kind}`]
    return [tab.id, tab.ref.thread]
  })
}

const active = (layout: Layout, card: CardId) => {
  const strip = stripOf(layout, card)
  return strip && activeTab(strip).id
}

/** Two cards: A on the left, B on the right, with focus on the right. */
function twoThreads(): Layout {
  return openThread(splitCard(openThread(createLayout(), A), first, 'row'), B)
}

describe('layout', () => {
  it('starts with one card drafting a thread', () => {
    const layout = createLayout()

    expect(tabsOf(layout, first)).toEqual([[0, 'draft']])
    expect(layout.anchor).toBeNull()
  })

  it('gives a new card a picker and focuses it', () => {
    const layout = splitCard(createLayout(), first, 'row')

    expect(tabsOf(layout, second)).toEqual([[1, 'picker']])
    expect(layout.focused).toBe(second)
  })

  it('opens a split before the card when asked', () => {
    const layout = splitCard(createLayout(), first, 'row', PICKER, 'before')

    expect(cardIds(layout.tree.root)).toEqual([second, first])
  })

  it('shows a different thread in each card', () => {
    const layout = twoThreads()

    expect(tabsOf(layout, first)).toEqual([[0, 'a']])
    expect(tabsOf(layout, second)).toEqual([[1, 'b']])
    expect(layout.anchor).toBe(B)
  })

  it('anchors on the thread of the card the user moves to', () => {
    expect(focusCard(twoThreads(), first).anchor).toBe(A)
  })

  it('keeps the anchor while the user is in a companion', () => {
    const layout = setTab(twoThreads(), second, tabId(1), FILES)

    expect(focusCard(focusCard(layout, first), second).anchor).toBe(A)
  })

  it('swaps the thread in the focused card, leaving the others', () => {
    const layout = openThread(twoThreads(), C)

    expect(tabsOf(layout, first)).toEqual([[0, 'a']])
    expect(tabsOf(layout, second)).toEqual([[1, 'c']])
    expect(layout.anchor).toBe(C)
  })

  it('goes to a thread that is already open instead of opening it twice', () => {
    const layout = openThread(twoThreads(), A)

    expect(layout.focused).toBe(first)
    expect(tabsOf(layout, second)).toEqual([[1, 'b']])
    expect(layout.anchor).toBe(A)
  })

  it('swaps the anchor tab and shows it when the focused card shows a companion', () => {
    const files = openTab(openThread(createLayout(), A), first, FILES)
    const layout = openThread(files, B)

    expect(tabsOf(layout, first)).toEqual([
      [0, 'b'],
      [1, 'follow:files'],
    ])
    expect(active(layout, first)).toBe(0)
    expect(layout.anchor).toBe(B)
  })

  it('opens a thread in a new tab, or in a new card beside', () => {
    const inTab = openThread(openThread(createLayout(), A), B, 'tab')
    const beside = openThread(openThread(createLayout(), A), B, {
      beside: first,
      axis: 'column',
    })

    expect(tabsOf(inTab, first)).toEqual([
      [0, 'a'],
      [1, 'b'],
    ])
    expect(tabsOf(beside, second)).toEqual([[1, 'b']])
  })

  it('fills a picker when a thread is dropped on its card, else adds a tab', () => {
    const picker = splitCard(openThread(createLayout(), A), first, 'row')
    const filled = openThread(picker, B, { card: second })
    const added = openThread(focusCard(filled, first), C, { card: second })

    expect(tabsOf(filled, second)).toEqual([[1, 'b']])
    expect(tabsOf(added, second)).toEqual([
      [1, 'b'],
      [2, 'c'],
    ])
    expect(added.focused).toBe(second)
  })

  it('moves an open thread to where it was dropped', () => {
    const layout = openThread(openTab(twoThreads(), second, FILES), A, { card: second, index: 0 })

    expect(cardIds(layout.tree.root)).toEqual([second])
    expect(tabsOf(layout, second)).toEqual([
      [0, 'a'],
      [1, 'b'],
      [2, 'follow:files'],
    ])
  })

  it('reuses the draft, and binds it to the thread it starts', () => {
    const drafting = newDraft(openThread(createLayout(), A))
    const again = newDraft(focusCard(splitCard(drafting, first, 'row'), second))
    const started = bindDraft(again, B)

    expect(tabsOf(drafting, first)).toEqual([
      [0, 'a'],
      [1, 'draft'],
    ])
    expect(again.focused).toBe(first)
    expect(tabsOf(started, first)).toEqual([
      [0, 'a'],
      [1, 'b'],
    ])
    expect(started.anchor).toBe(B)
  })

  it('drafts in a picker rather than beside it', () => {
    const layout = newDraft(splitCard(openThread(createLayout(), A), first, 'row'))

    expect(tabsOf(layout, second)).toEqual([[1, 'draft']])
  })

  it('closes a card with its last tab, and turns the last tab of all into a picker', () => {
    const closed = closeTab(twoThreads(), second, tabId(1))
    const reset = closeTab(closed, first, tabId(0))

    expect(cardIds(closed.tree.root)).toEqual([first])
    expect(tabsOf(reset, first)).toEqual([[0, 'picker']])
    expect(closeTab(reset, first, tabId(0))).toBe(reset)
  })

  it('moves the anchor to an open thread when its tab closes', () => {
    const layout = closeTab(twoThreads(), second, tabId(1))

    expect(layout.anchor).toBe(A)
    expect(layout.focused).toBe(first)
  })

  it('closes the other tabs, or the ones to the right', () => {
    const layout = openTab(openTab(openThread(createLayout(), A), first, FILES), first)

    expect(tabsOf(closeOtherTabs(layout, first, tabId(1)), first)).toEqual([[1, 'follow:files']])
    expect(tabsOf(closeTabsAfter(layout, first, tabId(0)), first)).toEqual([[0, 'a']])
    expect(active(closeTabsAfter(layout, first, tabId(0)), first)).toBe(0)
  })

  it('moves a tab to another card and closes the card it emptied', () => {
    const layout = moveTab(twoThreads(), tabId(1), first, 0)

    expect(tabsOf(layout, first)).toEqual([
      [1, 'b'],
      [0, 'a'],
    ])
    expect(cardIds(layout.tree.root)).toEqual([first])
  })

  it('splits a tab off into a card of its own, but never a lone tab', () => {
    const two = openTab(openThread(createLayout(), A), first, FILES)
    const layout = moveTabBeside(two, tabId(1), first, 'column')

    expect(tabsOf(layout, first)).toEqual([[0, 'a']])
    expect(tabsOf(layout, second)).toEqual([[1, 'follow:files']])
    expect(moveTabBeside(openThread(createLayout(), A), tabId(0), first, 'row').tree).toEqual(
      createLayout().tree,
    )
  })

  it('takes archived threads off the cards and moves the anchor tab on', () => {
    const layout = releaseThreads(twoThreads(), [A, B], C)

    expect(cardIds(layout.tree.root)).toEqual([second])
    expect(tabsOf(layout, second)).toEqual([[1, 'c']])
    expect(layout.anchor).toBe(C)
  })

  it('closes cards only while another stays', () => {
    const layout = twoThreads()

    expect(canCloseCard(layout, second)).toBe(true)
    expect(canCloseCard(closeCard(layout, second), first)).toBe(false)
  })

  it('maximizes any card and forgets a closed one', () => {
    const maximized = toggleMaximized(twoThreads(), second)

    expect(maximized.maximized).toBe(second)
    expect(closeCard(maximized, second).maximized).toBeNull()
    expect(toggleMaximized(maximized, second).maximized).toBeNull()
  })

  it('focuses the card it maximizes, and gives way when focus goes elsewhere', () => {
    const maximized = toggleMaximized(focusCard(twoThreads(), first), second)

    expect(maximized.focused).toBe(second)
    expect(focusCard(maximized, first).maximized).toBeNull()
    expect(focusCard(maximized, second).maximized).toBe(second)
  })
})

describe('showKind', () => {
  it('opens a card beside the focused one, and reuses it the next time', () => {
    const opened = showKind(openThread(createLayout(), A), 'files')

    expect(opened.card).toBe(second)
    expect(tabsOf(opened.layout, second)).toEqual([[1, 'follow:files']])
    expect(showKind(opened.layout, 'files').card).toBe(second)
  })

  it('brings a background tab of that kind forward rather than opening another', () => {
    const behind = openTab(openTab(twoThreads(), second, FILES), second, PICKER)
    const shown = showKind(focusCard(behind, first), 'files')

    expect(shown.card).toBe(second)
    expect(active(shown.layout, second)).toBe(2)
  })
})
