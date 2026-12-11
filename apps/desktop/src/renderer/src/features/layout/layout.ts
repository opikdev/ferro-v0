import type { ThreadId } from '@ferro/protocol'

import {
  activeTab,
  boundThread,
  type CardKind,
  closeTab as closeStripTab,
  createStrip,
  DRAFT,
  insertTab,
  isDraft,
  moveTab as moveStripTab,
  PICKER,
  selectTab as selectStripTab,
  setTabContent,
  type Tab,
  type TabContent,
  type TabId,
  type TabStrip,
  tabId,
  threadContent,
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
  type Side,
  splitCard as splitTreeCard,
} from './tree'

/** The cards on screen: how they split the space, each card's tabs, and where the user is. */
export interface Layout {
  readonly tree: CardTree
  readonly strips: Readonly<Partial<Record<CardId, TabStrip>>>
  /** The card the user last worked in; new tabs, opened threads and card commands land in it. */
  readonly focused: CardId
  /** The thread the user is in, which companion tabs follow: the last Thread tab they were in. */
  readonly anchor: ThreadId | null
  readonly maximized: CardId | null
  readonly nextTabId: number
}

/** Where `openThread` puts a thread that isn't open yet. */
export type Placement =
  /** In place of the focused card's Thread tab, else the anchor's, else a new tab there. */
  | 'focused'
  /** A new tab in the focused card. */
  | 'tab'
  /** That card: at `index` of its tabs, or in place of its picker or draft, else at the end. */
  | { card: CardId; index?: number }
  /** A new card beside `beside`; a new tab in the focused card when there's no room. */
  | { beside: CardId; axis: Axis; side?: Side }

/** One card starting a thread. */
export function createLayout(): Layout {
  const tree = createTree()
  const first = cardIds(tree.root)[0] ?? cardId(0)
  return {
    tree,
    strips: { [first]: createStrip({ id: tabId(0), ...DRAFT }) },
    focused: first,
    anchor: null,
    maximized: null,
    nextTabId: 1,
  }
}

export function stripOf(layout: Layout, card: CardId): TabStrip | undefined {
  return layout.strips[card]
}

/** Every tab with its card, in layout order. */
export function allTabs(layout: Layout): { card: CardId; tab: Tab }[] {
  return cardIds(layout.tree.root).flatMap((card) =>
    (stripOf(layout, card)?.tabs ?? []).map((tab) => ({ card, tab })),
  )
}

export function cardOfTab(layout: Layout, tab: TabId): CardId | undefined {
  return allTabs(layout).find((each) => each.tab.id === tab)?.card
}

/** The Thread tab showing `thread`; there is at most one. */
export function findThread(
  layout: Layout,
  thread: ThreadId,
): { card: CardId; tab: Tab } | undefined {
  return allTabs(layout).find((each) => boundThread(each.tab) === thread)
}

export function findDraft(layout: Layout): { card: CardId; tab: Tab } | undefined {
  return allTabs(layout).find((each) => isDraft(each.tab))
}

/** The threads that have a Thread tab. */
export function openThreads(layout: Layout): ThreadId[] {
  return allTabs(layout).flatMap(({ tab }) => boundThread(tab) ?? [])
}

/** The threads a Thread tab shows on screen now, as its card's active tab. */
export function shownThreads(layout: Layout): ThreadId[] {
  return cardIds(layout.tree.root).flatMap((card) => {
    const strip = stripOf(layout, card)
    return (strip && boundThread(activeTab(strip))) ?? []
  })
}

/** The thread a tab shows: its own, the anchor when it follows, none for drafts and pickers. */
export function threadOfTab(layout: Layout, tab: TabContent): ThreadId | null {
  if (tab.ref === null || tab.kind === null) return null
  return tab.ref === 'follow' ? layout.anchor : tab.ref.thread
}

export function focusedTab(layout: Layout): Tab | undefined {
  const strip = stripOf(layout, layout.focused)
  return strip && activeTab(strip)
}

function withStrip(layout: Layout, card: CardId, strip: TabStrip): Layout {
  return { ...layout, strips: { ...layout.strips, [card]: strip } }
}

function newTabId(layout: Layout): [TabId, Layout] {
  return [tabId(layout.nextTabId), { ...layout, nextTabId: layout.nextTabId + 1 }]
}

/**
 * Restores what every change keeps true: the focused card exists, and the anchor is the thread
 * of the Thread tab the user is in, or else stays on a thread that is still open somewhere.
 */
function settle(layout: Layout): Layout {
  const cards = cardIds(layout.tree.root)
  const focused = cards.includes(layout.focused) ? layout.focused : (cards[0] ?? layout.focused)
  const strip = stripOf(layout, focused)
  const here = strip && boundThread(activeTab(strip))
  const open = openThreads(layout)
  let anchor = layout.anchor
  if (here !== undefined) anchor = here
  else if (anchor === null || !open.includes(anchor))
    anchor = shownThreads(layout)[0] ?? open[0] ?? anchor
  // A maximized card gives way once focus goes to another, which would be out of sight.
  const maximized = layout.maximized === focused ? focused : null
  return focused === layout.focused && anchor === layout.anchor && maximized === layout.maximized
    ? layout
    : { ...layout, focused, anchor, maximized }
}

export function focusCard(layout: Layout, card: CardId): Layout {
  if (!stripOf(layout, card)) return layout
  return settle(layout.focused === card ? layout : { ...layout, focused: card })
}

export function selectTab(layout: Layout, card: CardId, tab: TabId): Layout {
  const strip = stripOf(layout, card)
  if (!strip) return layout
  return settle({ ...withStrip(layout, card, selectStripTab(strip, tab)), focused: card })
}

/** Opens a card beside `card` showing `content`, and moves focus to it. */
export function splitCard(
  layout: Layout,
  card: CardId,
  axis: Axis,
  content: TabContent = PICKER,
  side: Side = 'after',
): Layout {
  const result = splitTreeCard(layout.tree, card, axis, side)
  if (!result) return layout
  const [id, next] = newTabId(layout)
  const split = { ...next, tree: result.tree, maximized: null, focused: result.card }
  return settle(withStrip(split, result.card, createStrip({ id, ...content })))
}

export function canCloseCard(layout: Layout, card: CardId): boolean {
  return stripOf(layout, card) !== undefined && cardIds(layout.tree.root).length > 1
}

/** Closes a card; focus goes to the card before it, or after it when it was first. */
export function closeCard(layout: Layout, card: CardId): Layout {
  const tree = closeTreeCard(layout.tree, card)
  if (!tree) return layout
  const cards = cardIds(layout.tree.root)
  const at = cards.indexOf(card)
  const heir = cards[at === 0 ? 1 : at - 1] ?? layout.focused
  const { [card]: _closed, ...strips } = layout.strips
  return settle({
    ...layout,
    tree,
    strips,
    focused: layout.focused === card ? heir : layout.focused,
    maximized: layout.maximized === card ? null : layout.maximized,
  })
}

/** Adds a tab showing `content` to `card`, at `index` or the end, and brings it forward. */
export function openTab(
  layout: Layout,
  card: CardId,
  content: TabContent = PICKER,
  index?: number,
): Layout {
  const strip = stripOf(layout, card)
  if (!strip) return layout
  const [id, next] = newTabId(layout)
  const opened = withStrip(next, card, insertTab(strip, { id, ...content }, index))
  return settle({ ...opened, focused: card })
}

/** Changes what a tab shows, such as the kind a picker becomes or the thread a tab is bound to. */
export function setTab(layout: Layout, card: CardId, tab: TabId, content: TabContent): Layout {
  const strip = stripOf(layout, card)
  if (!strip) return layout
  return settle(withStrip(layout, card, setTabContent(strip, tab, content)))
}

/** Every tab can close, except a lone picker: there is always something to start from. */
export function canCloseTab(layout: Layout, card: CardId, tab: TabId): boolean {
  const strip = stripOf(layout, card)
  const closing = strip?.tabs.find((each) => each.id === tab)
  if (!strip || !closing) return false
  return strip.tabs.length > 1 || canCloseCard(layout, card) || closing.kind !== null
}

/** Closes a tab. A card's last tab closes the card; the last card's last tab becomes a picker. */
export function closeTab(layout: Layout, card: CardId, tab: TabId): Layout {
  const strip = stripOf(layout, card)
  if (!strip || !canCloseTab(layout, card, tab)) return layout
  const remaining = closeStripTab(strip, tab)
  if (remaining) return settle(withStrip(layout, card, remaining))
  if (canCloseCard(layout, card)) return closeCard(layout, card)
  return setTab(layout, card, tab, PICKER)
}

/** Closes every tab of `card` but `keep`. */
export function closeOtherTabs(layout: Layout, card: CardId, keep: TabId): Layout {
  const strip = stripOf(layout, card)
  const kept = strip?.tabs.find((each) => each.id === keep)
  if (!strip || !kept) return layout
  return settle({ ...withStrip(layout, card, createStrip(kept)), focused: card })
}

/** Closes the tabs right of `tab` in its card. */
export function closeTabsAfter(layout: Layout, card: CardId, tab: TabId): Layout {
  const strip = stripOf(layout, card)
  const at = strip?.tabs.findIndex((each) => each.id === tab) ?? -1
  const [first, ...rest] = strip?.tabs.slice(0, at + 1) ?? []
  if (!strip || at < 0 || !first) return layout
  const kept: TabStrip = { tabs: [first, ...rest], active: Math.min(strip.active, at) }
  return settle({ ...withStrip(layout, card, kept), focused: card })
}

/** Moves a tab to slot `index` of `target`'s strip, closing the card it leaves if it was its last. */
export function moveTab(layout: Layout, tab: TabId, target: CardId, index: number): Layout {
  const source = cardOfTab(layout, tab)
  const from = source === undefined ? undefined : stripOf(layout, source)
  const to = stripOf(layout, target)
  const moving = from?.tabs.find((each) => each.id === tab)
  if (source === undefined || !from || !to || !moving) return layout
  if (source === target)
    return settle({ ...withStrip(layout, target, moveStripTab(to, tab, index)), focused: target })

  const left = closeStripTab(from, tab)
  const moved = { ...withStrip(layout, target, insertTab(to, moving, index)), focused: target }
  return left ? settle(withStrip(moved, source, left)) : closeCard(moved, source)
}

/** Moves a tab into a new card beside `beside`; the card it leaves closes if it emptied. */
export function moveTabBeside(
  layout: Layout,
  tab: TabId,
  beside: CardId,
  axis: Axis,
  side: Side = 'after',
): Layout {
  const source = cardOfTab(layout, tab)
  if (source === undefined) return layout
  // A card's only tab can't leave it to sit beside it.
  if (source === beside && (stripOf(layout, source)?.tabs.length ?? 0) < 2) return layout
  const split = splitCard(layout, beside, axis, PICKER, side)
  if (split === layout) return layout
  const added = split.focused
  const picker = stripOf(split, added)?.tabs[0]
  const moved = moveTab(split, tab, added, 1)
  return picker ? closeTab(moved, added, picker.id) : moved
}

/** Whether a picker or draft is there to take whatever opens next. */
function isOpenSlot(tab: Tab): boolean {
  return tab.kind === null || isDraft(tab)
}

/**
 * Shows `thread`. Its open tab is brought forward, or moved when `where` names a card, since a
 * thread has one Thread tab; else it opens where `where` says. Either way it becomes the anchor.
 */
export function openThread(layout: Layout, thread: ThreadId, where: Placement = 'focused'): Layout {
  const opened = place(layout, thread, where)
  return opened.anchor === thread ? opened : { ...opened, anchor: thread }
}

function place(layout: Layout, thread: ThreadId, where: Placement): Layout {
  const content = threadContent(thread)
  const open = findThread(layout, thread)
  if (open) {
    if (typeof where === 'string') return selectTab(layout, open.card, open.tab.id)
    if ('beside' in where)
      return moveTabBeside(layout, open.tab.id, where.beside, where.axis, where.side)
    return moveTab(layout, open.tab.id, where.card, where.index ?? Number.POSITIVE_INFINITY)
  }

  if (where === 'tab') return openTab(layout, layout.focused, content)
  if (where === 'focused') {
    const here = focusedTab(layout)
    if (here?.kind === null || here?.kind === 'thread')
      return setTab(layout, layout.focused, here.id, content)
    const anchored = layout.anchor === null ? undefined : findThread(layout, layout.anchor)
    // Brought to the front: a sidebar click that only changed a tab behind a companion would
    // show nothing, while the companion quietly switched threads.
    if (anchored)
      return selectTab(
        setTab(layout, anchored.card, anchored.tab.id, content),
        anchored.card,
        anchored.tab.id,
      )
    return openTab(layout, layout.focused, content)
  }
  if ('beside' in where) {
    const split = splitCard(layout, where.beside, where.axis, content, where.side)
    return split === layout ? openTab(layout, layout.focused, content) : split
  }
  const strip = stripOf(layout, where.card)
  if (!strip) return layout
  const active = activeTab(strip)
  if (where.index === undefined && isOpenSlot(active))
    return focusCard(setTab(layout, where.card, active.id, content), where.card)
  return openTab(layout, where.card, content, where.index)
}

/** Opens the new-thread composer: the one already open, else in the focused card. */
export function newDraft(layout: Layout): Layout {
  const draft = findDraft(layout)
  if (draft) return selectTab(layout, draft.card, draft.tab.id)
  const here = focusedTab(layout)
  if (here?.kind === null) return setTab(layout, layout.focused, here.id, DRAFT)
  return openTab(layout, layout.focused, DRAFT)
}

/** The draft became `thread`: its tab now shows it. With no draft open, `thread` opens. */
export function bindDraft(layout: Layout, thread: ThreadId): Layout {
  const draft = findDraft(layout)
  if (!draft) return openThread(layout, thread)
  return openThread(setTab(layout, draft.card, draft.tab.id, threadContent(thread)), thread)
}

/**
 * Takes threads the user archived or deleted off the cards. The anchor's tab moves on to `next`,
 * as the list does; every other tab of theirs closes.
 */
export function releaseThreads(
  layout: Layout,
  threads: readonly ThreadId[],
  next?: ThreadId,
): Layout {
  let result = layout
  const anchored = layout.anchor !== null && threads.includes(layout.anchor)
  for (const { card, tab } of allTabs(layout)) {
    const thread = boundThread(tab)
    if (thread === undefined || !threads.includes(thread)) continue
    const movesOn = anchored && thread === layout.anchor && next !== undefined
    result = movesOn
      ? openThread(setTab(result, card, tab.id, threadContent(next)), next)
      : closeTab(result, card, tab.id)
  }
  return result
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

/** Maximizing a card also focuses it, since the card that had focus goes out of sight. */
export function toggleMaximized(layout: Layout, card: CardId): Layout {
  if (layout.maximized === card) return { ...layout, maximized: null }
  return settle({ ...layout, focused: card, maximized: card })
}

/**
 * Puts a card of `kind` on screen beside the focused card: one already showing it, else a tab
 * of that kind brought forward, else a new card beside, else a new tab in another card. The
 * focused card itself is never taken over. Returns the layout and that card.
 */
export function showKind(
  layout: Layout,
  kind: CardKind,
  fits: (card: CardId, axis: Axis) => boolean = () => true,
): { layout: Layout; card: CardId } {
  const from = layout.focused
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
  const content: TabContent = { kind, ref: 'follow' }
  const split = fits(from, 'row') ? splitCard(layout, from, 'row', content) : layout
  if (split !== layout) return { layout: split, card: split.focused }
  const other = cards.find((card) => card !== from) ?? from
  return { layout: openTab(layout, other, content), card: other }
}
