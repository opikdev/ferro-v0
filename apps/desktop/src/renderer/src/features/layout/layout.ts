import {
  activeTab,
  type CardKind,
  closeTab as closeStripTab,
  createStrip,
  insertTab,
  moveTab as moveStripTab,
  selectTab as selectStripTab,
  setTabKind,
  type Tab,
  type TabId,
  type TabStrip,
  tabId,
} from './tabs'
import {
  type Axis,
  type CardId,
  type CardTree,
  cardId,
  cardIds,
  closeCard as closeTreeCard,
  createTree,
  evenDivider,
  moveDivider,
  splitCard as splitTreeCard,
} from './tree'

/** The cards on screen: how they split the space, each card's tabs, and the maximized one. */
export interface Layout {
  readonly tree: CardTree
  readonly strips: Readonly<Partial<Record<CardId, TabStrip>>>
  readonly maximized: CardId | null
  readonly nextTabId: number
}

/** One card showing the thread. */
export function createLayout(): Layout {
  const tree = createTree()
  const [first] = cardIds(tree.root)
  if (first === undefined) throw new Error('a new card tree always has a card')
  return {
    tree,
    strips: { [first]: createStrip({ id: tabId(0), kind: 'thread' }) },
    maximized: null,
    nextTabId: 1,
  }
}

export function stripOf(layout: Layout, card: CardId): TabStrip | undefined {
  return layout.strips[card]
}

export function cardOfTab(layout: Layout, tab: TabId): CardId | undefined {
  return cardIds(layout.tree.root).find((card) =>
    stripOf(layout, card)?.tabs.some((each) => each.id === tab),
  )
}

function newTab(layout: Layout): [Tab, Layout] {
  return [
    { id: tabId(layout.nextTabId), kind: null },
    { ...layout, nextTabId: layout.nextTabId + 1 },
  ]
}

function withStrip(layout: Layout, card: CardId, strip: TabStrip): Layout {
  return { ...layout, strips: { ...layout.strips, [card]: strip } }
}

/** Opens a card beside `card` that offers the picker. */
export function splitCard(layout: Layout, card: CardId, axis: Axis): Layout {
  const result = splitTreeCard(layout.tree, card, axis)
  if (!result) return layout
  const [tab, next] = newTab(layout)
  return withStrip({ ...next, tree: result.tree, maximized: null }, result.card, createStrip(tab))
}

export function closeCard(layout: Layout, card: CardId): Layout {
  const tree = closeTreeCard(layout.tree, card)
  if (!tree) return layout
  const { [card]: _closed, ...strips } = layout.strips
  return { ...layout, tree, strips, maximized: layout.maximized === card ? null : layout.maximized }
}

export function openTab(layout: Layout, card: CardId): Layout {
  const strip = stripOf(layout, card)
  if (!strip) return layout
  const [tab, next] = newTab(layout)
  return withStrip(next, card, insertTab(strip, tab))
}

export function selectTab(layout: Layout, card: CardId, tab: TabId): Layout {
  const strip = stripOf(layout, card)
  return strip ? withStrip(layout, card, selectStripTab(strip, tab)) : layout
}

export function chooseKind(layout: Layout, card: CardId, tab: TabId, kind: CardKind): Layout {
  const strip = stripOf(layout, card)
  return strip ? withStrip(layout, card, setTabKind(strip, tab, kind)) : layout
}

/** The thread is what Ferro is for, so its last tab stays open, and so does the card holding it. */
export function isLastThreadTab(layout: Layout, tab: TabId): boolean {
  const threads = cardIds(layout.tree.root).flatMap(
    (card) => stripOf(layout, card)?.tabs.filter((each) => each.kind === 'thread') ?? [],
  )
  return threads.length === 1 && threads[0]?.id === tab
}

export function canCloseCard(layout: Layout, card: CardId): boolean {
  const strip = stripOf(layout, card)
  return (
    strip !== undefined &&
    cardIds(layout.tree.root).length > 1 &&
    !strip.tabs.some((each) => isLastThreadTab(layout, each.id))
  )
}

export function canCloseTab(layout: Layout, card: CardId, tab: TabId): boolean {
  const strip = stripOf(layout, card)
  if (!strip || isLastThreadTab(layout, tab)) return false
  return strip.tabs.length > 1 || canCloseCard(layout, card)
}

/** Closes a tab; closing a card's last tab closes the card, unless it is the only one. */
export function closeTab(layout: Layout, card: CardId, tab: TabId): Layout {
  const strip = stripOf(layout, card)
  if (!strip || !canCloseTab(layout, card, tab)) return layout
  const remaining = closeStripTab(strip, tab)
  return remaining ? withStrip(layout, card, remaining) : closeCard(layout, card)
}

/** Moves a tab to slot `index` of `target`'s strip, closing the card it leaves if it was its last. */
export function moveTab(layout: Layout, tab: TabId, target: CardId, index: number): Layout {
  const source = cardOfTab(layout, tab)
  const from = source === undefined ? undefined : stripOf(layout, source)
  const to = stripOf(layout, target)
  const moving = from?.tabs.find((each) => each.id === tab)
  if (source === undefined || !from || !to || !moving) return layout
  if (source === target) return withStrip(layout, target, moveStripTab(to, tab, index))

  const left = closeStripTab(from, tab)
  const moved = withStrip(layout, target, insertTab(to, moving, index))
  return left ? withStrip(moved, source, left) : closeCard(moved, source)
}

export function resizeSplit(
  layout: Layout,
  path: readonly number[],
  divider: number,
  boundary: number,
  min: number,
): Layout {
  return { ...layout, tree: moveDivider(layout.tree, path, divider, boundary, min) }
}

export function evenSplit(layout: Layout, path: readonly number[], divider: number): Layout {
  return { ...layout, tree: evenDivider(layout.tree, path, divider) }
}

export function toggleMaximized(layout: Layout, card: CardId): Layout {
  return { ...layout, maximized: layout.maximized === card ? null : card }
}

/**
 * Puts a card of `kind` on screen for something `from` asked to show: one already showing it,
 * else a tab of that kind brought forward, else a new card beside `from`, else a new tab in
 * another card. `from` itself is never taken over. Returns the layout and that card.
 */
export function showKind(
  layout: Layout,
  from: CardId,
  kind: CardKind,
): { layout: Layout; card: CardId } {
  const cards = cardIds(layout.tree.root)
  const showing = cards.find((card) => {
    const strip = stripOf(layout, card)
    return strip && activeTab(strip).kind === kind
  })
  if (showing !== undefined) return { layout, card: showing }
  for (const card of cards) {
    const tab = stripOf(layout, card)?.tabs.find((each) => each.kind === kind)
    if (tab) return { layout: selectTab(layout, card, tab.id), card }
  }
  const split = splitCard(layout, from, 'row')
  if (split !== layout) {
    const card = cardId(layout.tree.nextId)
    return { layout: withKind(split, card, kind), card }
  }
  const other = cards.find((card) => card !== from) ?? from
  return { layout: withKind(openTab(layout, other), other, kind), card: other }
}

/** Gives `card`'s active tab, a fresh picker, its kind. */
function withKind(layout: Layout, card: CardId, kind: CardKind): Layout {
  const strip = stripOf(layout, card)
  return strip ? chooseKind(layout, card, activeTab(strip).id, kind) : layout
}
