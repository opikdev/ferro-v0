import type { ThreadId } from '@ferro/protocol'

import {
  closeTab as closeStripTab,
  createStrip,
  insertTab,
  moveTab as moveStripTab,
  selectTab as selectStripTab,
  type Tab,
  type TabId,
  type TabStrip,
  tabId,
  type ToolKind,
} from './tabs'
import {
  appendCard,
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
  insertBesideUnit,
  moveCard as moveTreeCard,
  splitCard as splitTreeCard,
} from './tree'

/** The thread card: the left-most card of every column, which never closes or splits. */
export const THREAD_CARD = cardId(0)

/** Which of the two columns: the left one, or the one beside it. */
export type Slot = 0 | 1

/** What a column shows: a thread, or the new-thread screen (`null`). */
export interface Column {
  readonly thread: ThreadId | null
  /** The card the user was last in here. */
  readonly card: CardId
}

/** One thread's tool cards beside its thread card, kept while the thread is off screen. */
export interface Tools {
  /** Card 0 is the thread card; the root is it alone or a row that starts with it. */
  readonly tree: CardTree
  readonly strips: Readonly<Partial<Record<CardId, TabStrip>>>
  /** The user opened, moved or closed a tool here, so tools no longer open by themselves. */
  readonly arranged: boolean
  /** When the thread was last shown, so old entries can be let go. */
  readonly seen: number
}

/** The columns on screen and every thread's tools. */
export interface Layout {
  readonly columns: readonly [Column] | readonly [Column, Column]
  readonly focused: Slot
  /** The left column's share of the width when there are two. */
  readonly split: number
  /** By `toolsKey`. */
  readonly tools: Readonly<Partial<Record<string, Tools>>>
  readonly maximized: { slot: Slot; card: CardId } | null
  readonly nextTabId: number
  /** What the new-thread screen shows: the composer or every project's Board, never both. */
  readonly newView: NewView
}

export type NewView = 'compose' | 'board'

/** The new-thread screen's tools, kept apart from any thread's. */
const NEW_SCREEN = ''

/** Entries kept for threads off screen: the most recent, and none older than this. */
export const TOOLS_KEPT = 300
export const TOOLS_KEPT_MS = 30 * 24 * 60 * 60 * 1000

export function toolsKey(thread: ThreadId | null): string {
  return thread ?? NEW_SCREEN
}

export function createTools(seen = 0): Tools {
  return { tree: createTree(), strips: {}, arranged: false, seen }
}

/** The new-thread screen in one column. */
export function createLayout(): Layout {
  return {
    columns: [{ thread: null, card: THREAD_CARD }],
    focused: 0,
    split: 0.5,
    tools: {},
    maximized: null,
    nextTabId: 1,
    newView: 'compose',
  }
}

export function columnAt(layout: Layout, slot: Slot): Column | undefined {
  return layout.columns[slot]
}

export function focusedColumn(layout: Layout): Column {
  return layout.columns[layout.focused] ?? layout.columns[0]
}

/** The tools of the column at `slot`; a thread never arranged has its thread card alone. */
export function toolsAt(layout: Layout, slot: Slot): Tools {
  const column = columnAt(layout, slot)
  return (column && layout.tools[toolsKey(column.thread)]) ?? createTools()
}

export function slotOf(layout: Layout, thread: ThreadId | null): Slot | undefined {
  const at = layout.columns.findIndex((column) => column.thread === thread)
  return at === 0 || at === 1 ? at : undefined
}

/** The threads the columns show. */
export function shownThreads(layout: Layout): ThreadId[] {
  return layout.columns.flatMap((column) => column.thread ?? [])
}

/** The column's tool cards in layout order, without the thread card. */
export function toolCards(tools: Tools): CardId[] {
  return cardIds(tools.tree.root).filter((card) => card !== THREAD_CARD)
}

/** Every tool tab with its card, in layout order. */
export function toolTabs(tools: Tools): { card: CardId; tab: Tab }[] {
  return toolCards(tools).flatMap((card) =>
    (tools.strips[card]?.tabs ?? []).map((tab) => ({ card, tab })),
  )
}

export function findKind(
  tools: Tools,
  kind: ToolKind | null,
): { card: CardId; tab: Tab } | undefined {
  return toolTabs(tools).find(({ tab }) => tab.kind === kind)
}

export function cardOfTab(tools: Tools, tab: TabId): CardId | undefined {
  return toolTabs(tools).find((each) => each.tab.id === tab)?.card
}

function withColumns(layout: Layout, columns: readonly Column[]): Layout {
  const [first, second] = columns
  if (!first) return layout
  return { ...layout, columns: second ? [first, second] : [first] }
}

function setColumn(layout: Layout, slot: Slot, column: Column): Layout {
  return withColumns(layout, layout.columns.with(slot, column))
}

function setTools(layout: Layout, slot: Slot, tools: Tools): Layout {
  const column = columnAt(layout, slot)
  if (!column) return layout
  return { ...layout, tools: { ...layout.tools, [toolsKey(column.thread)]: tools } }
}

/** Changes the tools at `slot` as the user's own arrangement. */
function arrange(layout: Layout, slot: Slot, change: (tools: Tools) => Tools): Layout {
  const tools = toolsAt(layout, slot)
  const next = change(tools)
  if (next === tools) return layout
  return setTools(layout, slot, { ...next, arranged: true })
}

/** Moves focus to `card` in the column at `slot`, when it's there. */
export function focusCard(layout: Layout, slot: Slot, card: CardId): Layout {
  const column = columnAt(layout, slot)
  if (!column || !cardIds(toolsAt(layout, slot).tree.root).includes(card)) return layout
  if (layout.focused === slot && column.card === card) return layout
  const maximized =
    layout.maximized && (layout.maximized.slot !== slot || layout.maximized.card !== card)
      ? null
      : layout.maximized
  return { ...setColumn(layout, slot, { ...column, card }), focused: slot, maximized }
}

/** Marks the threads in the columns seen at `now`; done as they leave too, so tools made while
 * a thread was shown count from when it went. */
function touch(layout: Layout, now: number): Layout {
  const stamped = layout.columns.flatMap((column) => {
    const key = toolsKey(column.thread)
    const kept = layout.tools[key]
    return kept && kept.seen !== now ? [[key, { ...kept, seen: now }] as const] : []
  })
  if (stamped.length === 0) return layout
  return { ...layout, tools: { ...layout.tools, ...Object.fromEntries(stamped) } }
}

/** Where `openThread` puts a thread that isn't on screen. */
export type Placement = 'focused' | 'beside'

/**
 * Shows `thread`: a column already showing it gets focus; else it takes the focused column, or
 * opens beside it (replacing the column that isn't focused when there are two).
 */
export function openThread(
  layout: Layout,
  thread: ThreadId,
  where: Placement = 'focused',
  now = Date.now(),
): Layout {
  const shown = slotOf(layout, thread)
  if (shown !== undefined) return focusSlot(layout, shown)
  const column: Column = { thread, card: THREAD_CARD }
  const left = touch(layout, now)
  // Nothing opens beside the new-thread screen: the thread takes its place.
  const replace = where === 'focused' || columnAt(left, left.focused)?.thread === null
  let next: Layout
  if (replace) next = setColumn(left, left.focused, column)
  else if (left.columns.length === 1)
    next = { ...withColumns(left, [...left.columns, column]), focused: 1 }
  else {
    const other: Slot = left.focused === 0 ? 1 : 0
    next = { ...setColumn(left, other, column), focused: other }
  }
  return touch({ ...next, maximized: null }, now)
}

export function focusSlot(layout: Layout, slot: Slot): Layout {
  if (!columnAt(layout, slot) || layout.focused === slot) return layout
  return { ...layout, focused: slot, maximized: null }
}

/** Opens the new-thread screen, which always takes the whole width: it never shares the window. */
export function openNewScreen(layout: Layout, now = Date.now()): Layout {
  return {
    ...withColumns(touch(layout, now), [{ thread: null, card: THREAD_CARD }]),
    focused: 0,
    maximized: null,
    newView: 'compose',
  }
}

/** Puts back the columns the new-thread screen took over. */
export function restoreColumns(
  layout: Layout,
  columns: Layout['columns'],
  focused: Slot,
  now = Date.now(),
): Layout {
  const next = withColumns(touch(layout, now), columns)
  return { ...next, focused: next.columns[focused] ? focused : 0, maximized: null }
}

/** Switches the new-thread screen between the composer and the Board. */
export function setNewView(layout: Layout, view: NewView): Layout {
  return layout.newView === view ? layout : { ...layout, newView: view }
}

/** The new-thread screen became `thread`: its column now shows it. Else `thread` opens. */
export function bindNewScreen(layout: Layout, thread: ThreadId, now = Date.now()): Layout {
  const slot = slotOf(layout, null)
  if (slot === undefined) return openThread(layout, thread, 'focused', now)
  return touch({ ...setColumn(layout, slot, { thread, card: THREAD_CARD }), focused: slot }, now)
}

/** Closes the column at `slot` when there are two; the other takes all the width. */
export function closeColumn(layout: Layout, slot: Slot, now = Date.now()): Layout {
  if (layout.columns.length < 2) return layout
  const left = touch(layout, now)
  const next = withColumns(
    left,
    left.columns.filter((_, index) => index !== slot),
  )
  return { ...next, focused: 0, maximized: null }
}

/**
 * Takes threads the user archived or deleted off screen and forgets their tools. A column
 * showing one closes, or becomes the new-thread screen when it's the only one.
 */
export function releaseThreads(layout: Layout, threads: readonly ThreadId[]): Layout {
  let next = layout
  for (const thread of threads) {
    const slot = slotOf(next, thread)
    if (slot === undefined) continue
    next =
      next.columns.length > 1
        ? closeColumn(next, slot)
        : setColumn(next, slot, { thread: null, card: THREAD_CARD })
  }
  const tools = Object.fromEntries(
    Object.entries(next.tools).filter(([key]) => !threads.some((thread) => thread === key)),
  )
  return { ...next, tools, maximized: next === layout ? layout.maximized : null }
}

/**
 * Lets go of the tools of threads off screen that are gone, unseen since `now - TOOLS_KEPT_MS`,
 * or beyond the `TOOLS_KEPT` most recent. A thread on screen that is gone, such as one archived
 * in another window or deleted while the app was closed, leaves as if archived here.
 */
export function pruneTools(
  before: Layout,
  exists: (thread: ThreadId) => boolean,
  now = Date.now(),
): Layout {
  const gone = before.columns.flatMap(({ thread }) =>
    thread !== null && !exists(thread) ? [thread] : [],
  )
  const layout = gone.length > 0 ? releaseThreads(before, gone) : before
  const shown = new Set(layout.columns.map((column) => toolsKey(column.thread)))
  const entries = Object.entries(layout.tools).flatMap(([key, tools]) =>
    tools ? [{ key, tools }] : [],
  )
  const keeps = ({ key, tools }: { key: string; tools: Tools }) =>
    shown.has(key) || key === NEW_SCREEN || (exists(key) && now - tools.seen <= TOOLS_KEPT_MS)
  const kept = entries
    .filter(keeps)
    .toSorted(
      (a, b) => Number(shown.has(b.key)) - Number(shown.has(a.key)) || b.tools.seen - a.tools.seen,
    )
    .slice(0, TOOLS_KEPT)
  if (kept.length === entries.length) return layout
  return { ...layout, tools: Object.fromEntries(kept.map(({ key, tools }) => [key, tools])) }
}

function newTabId(layout: Layout): [TabId, Layout] {
  return [tabId(layout.nextTabId), { ...layout, nextTabId: layout.nextTabId + 1 }]
}

/** Where a tool that isn't open yet goes. */
export type ToolPlace = 'card' | 'tab'

/**
 * Shows a tool of `kind` in the column at `slot`: its tab brought forward when it's open, else a
 * new card at the right of the column (`'card'`), or a new tab in the focused tool card, else the
 * right-most one (`'tab'`). Focus goes to its card. `auto` opens it only if the user hasn't
 * arranged this column's tools. A `null` kind is a tab to pick the tool in.
 */
export function showTool(
  layout: Layout,
  slot: Slot,
  kind: ToolKind | null,
  place: ToolPlace,
  auto = false,
): Layout {
  const column = columnAt(layout, slot)
  if (!column) return layout
  // The new-thread screen has no tool cards: its Board is a view of its own.
  if (column.thread === null)
    return kind === 'board' && !auto ? setNewView(layout, 'board') : layout
  const tools = toolsAt(layout, slot)
  const open = findKind(tools, kind)
  if (open) {
    const strip = tools.strips[open.card]
    if (!strip) return layout
    const selected = setTools(layout, slot, {
      ...tools,
      strips: { ...tools.strips, [open.card]: selectStripTab(strip, open.tab.id) },
    })
    return auto ? selected : focusCard(selected, slot, open.card)
  }
  if (auto && tools.arranged) return layout

  const [id, next] = newTabId(layout)
  const tab: Tab = { id, kind }
  const cards = toolCards(tools)
  const host = cards.includes(column.card) ? column.card : cards.at(-1)
  let opened: Tools
  let card: CardId
  if (place === 'tab' && host !== undefined) {
    const strip = tools.strips[host]
    if (!strip) return layout
    opened = { ...tools, strips: { ...tools.strips, [host]: insertTab(strip, tab) } }
    card = host
  } else {
    const added = appendCard(tools.tree)
    opened = {
      ...tools,
      tree: added.tree,
      strips: { ...tools.strips, [added.card]: createStrip(tab) },
    }
    card = added.card
  }
  const shown = setTools(next, slot, { ...opened, arranged: tools.arranged || !auto })
  return auto ? shown : focusCard(shown, slot, card)
}

export function selectTab(layout: Layout, slot: Slot, card: CardId, tab: TabId): Layout {
  const tools = toolsAt(layout, slot)
  const strip = tools.strips[card]
  if (!strip) return layout
  const next = setTools(layout, slot, {
    ...tools,
    strips: { ...tools.strips, [card]: selectStripTab(strip, tab) },
  })
  return focusCard(next, slot, card)
}

/** Closes a tool card; focus goes to the card before it. The thread card never closes. */
export function closeCard(layout: Layout, slot: Slot, card: CardId): Layout {
  if (card === THREAD_CARD) return layout
  const tools = toolsAt(layout, slot)
  const tree = closeTreeCard(tools.tree, card)
  const column = columnAt(layout, slot)
  if (!tree || !column) return layout
  const order = cardIds(tools.tree.root)
  const heir = order[Math.max(order.indexOf(card) - 1, 0)] ?? THREAD_CARD
  const { [card]: _closed, ...strips } = tools.strips
  const next = arrange(layout, slot, () => ({ ...tools, tree, strips }))
  const focusedCard = column.card === card ? heir : column.card
  const maximized =
    layout.maximized?.slot === slot && layout.maximized.card === card ? null : layout.maximized
  return { ...setColumn(next, slot, { ...column, card: focusedCard }), maximized }
}

/** Closes a tool tab; a card goes with its last one. */
export function closeTab(layout: Layout, slot: Slot, card: CardId, tab: TabId): Layout {
  const tools = toolsAt(layout, slot)
  const strip = tools.strips[card]
  if (!strip?.tabs.some((each) => each.id === tab)) return layout
  const remaining = closeStripTab(strip, tab)
  if (!remaining) return closeCard(layout, slot, card)
  return arrange(layout, slot, () => ({ ...tools, strips: { ...tools.strips, [card]: remaining } }))
}

/** Closes every tab of `card` but `keep`. */
export function closeOtherTabs(layout: Layout, slot: Slot, card: CardId, keep: TabId): Layout {
  const tools = toolsAt(layout, slot)
  const kept = tools.strips[card]?.tabs.find((each) => each.id === keep)
  if (!kept) return layout
  return arrange(layout, slot, () => ({
    ...tools,
    strips: { ...tools.strips, [card]: createStrip(kept) },
  }))
}

/** Closes the tabs right of `tab` in its card. */
export function closeTabsAfter(layout: Layout, slot: Slot, card: CardId, tab: TabId): Layout {
  const tools = toolsAt(layout, slot)
  const strip = tools.strips[card]
  const at = strip?.tabs.findIndex((each) => each.id === tab) ?? -1
  const [first, ...rest] = strip?.tabs.slice(0, at + 1) ?? []
  if (!strip || at < 0 || !first || at === strip.tabs.length - 1) return layout
  const kept: TabStrip = { tabs: [first, ...rest], active: Math.min(strip.active, at) }
  return arrange(layout, slot, () => ({ ...tools, strips: { ...tools.strips, [card]: kept } }))
}

/** Back to the thread card alone. */
export function closeAllTools(layout: Layout, slot: Slot): Layout {
  const column = columnAt(layout, slot)
  if (!column || toolCards(toolsAt(layout, slot)).length === 0) return layout
  const next = arrange(layout, slot, (tools) => ({ ...tools, tree: createTree(), strips: {} }))
  const maximized = layout.maximized?.slot === slot ? null : layout.maximized
  return { ...setColumn(next, slot, { ...column, card: THREAD_CARD }), maximized }
}

/** A tool landing on a card takes the place of the tab there waiting to pick one. */
function fillPicker(strip: TabStrip, landed: Tab): TabStrip {
  if (landed.kind === null) return strip
  const [first, ...rest] = strip.tabs.filter((tab) => tab.kind !== null || tab.id === landed.id)
  if (!first) return strip
  const tabs: TabStrip['tabs'] = [first, ...rest]
  return { tabs, active: tabs.findIndex((tab) => tab.id === landed.id) }
}

/** Moves a tab to slot `index` of tool card `target` in the same column. */
export function moveTab(
  layout: Layout,
  slot: Slot,
  tab: TabId,
  target: CardId,
  index: number,
): Layout {
  const tools = toolsAt(layout, slot)
  const source = cardOfTab(tools, tab)
  const from = source === undefined ? undefined : tools.strips[source]
  const to = tools.strips[target]
  const moving = from?.tabs.find((each) => each.id === tab)
  if (source === undefined || !from || !to || !moving) return layout
  if (source === target) {
    const moved = arrange(layout, slot, () => ({
      ...tools,
      strips: { ...tools.strips, [target]: moveStripTab(to, tab, index) },
    }))
    return focusCard(moved, slot, target)
  }
  const left = closeStripTab(from, tab)
  const strips = { ...tools.strips, [target]: fillPicker(insertTab(to, moving, index), moving) }
  const moved = arrange(layout, slot, () => ({
    ...tools,
    strips: left ? { ...strips, [source]: left } : strips,
  }))
  const closed = left ? moved : closeCard(moved, slot, source)
  return focusCard(closed, slot, target)
}

/**
 * Moves a tab into a new tool card beside `beside`; a card it empties closes. Beside the thread
 * it goes beside the thread's whole unit, so the thread keeps its width.
 */
export function moveTabBeside(
  layout: Layout,
  slot: Slot,
  tab: TabId,
  beside: CardId,
  axis: Axis,
  side: Side = 'after',
): Layout {
  const tools = toolsAt(layout, slot)
  const source = cardOfTab(tools, tab)
  const moving =
    source === undefined ? undefined : tools.strips[source]?.tabs.find((each) => each.id === tab)
  if (source === undefined || !moving) return layout
  // A card's only tab can't leave it to sit beside it.
  if (source === beside && (tools.strips[source]?.tabs.length ?? 0) < 2) return layout
  const split =
    beside === THREAD_CARD && axis === 'row'
      ? insertBesideUnit(tools.tree, THREAD_CARD, side)
      : splitTreeCard(tools.tree, beside, axis, side)
  if (!split) return layout
  const from = tools.strips[source]
  const left = from && closeStripTab(from, tab)
  const strips = { ...tools.strips, [split.card]: createStrip(moving) }
  const moved = arrange(layout, slot, () => ({
    ...tools,
    tree: split.tree,
    strips: left ? { ...strips, [source]: left } : strips,
  }))
  const closed = left ? moved : closeCard(moved, slot, source)
  return focusCard(closed, slot, split.card)
}

/** Moves the thread card to the `side` of `beside`; it never joins a card's tabs. */
export function moveThreadCard(
  layout: Layout,
  slot: Slot,
  beside: CardId,
  axis: Axis,
  side: Side,
): Layout {
  const tools = toolsAt(layout, slot)
  const tree = moveTreeCard(tools.tree, THREAD_CARD, beside, axis, side)
  if (!tree) return layout
  return focusCard(
    arrange(layout, slot, () => ({ ...tools, tree })),
    slot,
    THREAD_CARD,
  )
}

/**
 * Opens a card beside `card` with a tab to pick its tool in; focus goes there. To the thread's
 * right it comes after the thread's whole unit, so the thread keeps its width.
 */
export function splitCard(layout: Layout, slot: Slot, card: CardId, axis: Axis): Layout {
  if (columnAt(layout, slot)?.thread === null) return layout
  const { tree } = toolsAt(layout, slot)
  const split =
    card === THREAD_CARD && axis === 'row'
      ? insertBesideUnit(tree, THREAD_CARD, 'after')
      : splitTreeCard(tree, card, axis, 'after')
  if (!split) return layout
  const [id, next] = newTabId(layout)
  const opened = arrange(next, slot, (tools) => ({
    ...tools,
    tree: split.tree,
    strips: { ...tools.strips, [split.card]: createStrip({ id, kind: null }) },
  }))
  return focusCard(opened, slot, split.card)
}

/** Adds a tab to pick a tool in to `card`, after its active one; one already there comes forward. */
export function addPickerTab(layout: Layout, slot: Slot, card: CardId): Layout {
  const strip = toolsAt(layout, slot).strips[card]
  if (!strip) return layout
  const waiting = strip.tabs.find((tab) => tab.kind === null)
  if (waiting) return selectTab(layout, slot, card, waiting.id)
  const [id, next] = newTabId(layout)
  const added = arrange(next, slot, (tools) => ({
    ...tools,
    strips: { ...tools.strips, [card]: insertTab(strip, { id, kind: null }) },
  }))
  return focusCard(added, slot, card)
}

/**
 * The user picked `kind` for the picker tab `tab`. A tool open elsewhere in the column comes
 * forward instead, and the picker tab goes, since a column has one of each.
 */
export function pickTool(layout: Layout, slot: Slot, tab: TabId, kind: ToolKind): Layout {
  const tools = toolsAt(layout, slot)
  const card = cardOfTab(tools, tab)
  const strip = card === undefined ? undefined : tools.strips[card]
  if (card === undefined || !strip) return layout
  const open = findKind(tools, kind)
  if (open) {
    const closed = closeTab(layout, slot, card, tab)
    const host = cardOfTab(toolsAt(closed, slot), open.tab.id)
    return host === undefined ? closed : selectTab(closed, slot, host, open.tab.id)
  }
  const tabs = strip.tabs.map((each) => (each.id === tab ? { id: tab, kind } : each))
  const [first, ...rest] = tabs
  if (!first) return layout
  const picked = arrange(layout, slot, () => ({
    ...tools,
    strips: { ...tools.strips, [card]: { ...strip, tabs: [first, ...rest] } },
  }))
  return focusCard(picked, slot, card)
}

export function resizeSplit(
  layout: Layout,
  slot: Slot,
  path: readonly number[],
  divider: number,
  boundary: number,
  min: number,
): Layout {
  return arrange(layout, slot, (tools) => {
    const tree = moveDivider(tools.tree, path, divider, boundary, min)
    return tree === tools.tree ? tools : { ...tools, tree }
  })
}

export function evenSplit(
  layout: Layout,
  slot: Slot,
  path: readonly number[],
  divider: number,
): Layout {
  return arrange(layout, slot, (tools) => {
    const tree = evenDivider(tools.tree, path, divider)
    return tree === tools.tree ? tools : { ...tools, tree }
  })
}

/** Moves the divider between the columns; each keeps at least `min` of the width. */
export function resizeColumns(layout: Layout, share: number, min: number): Layout {
  const split = Math.min(Math.max(share, min), 1 - min)
  return split === layout.split ? layout : { ...layout, split }
}

/** Maximizing a card also focuses it, since the card that had focus goes out of sight. */
export function toggleMaximized(layout: Layout, slot: Slot, card: CardId): Layout {
  const { maximized } = layout
  if (maximized?.slot === slot && maximized.card === card) return { ...layout, maximized: null }
  if (columnAt(layout, slot)?.thread === null) return layout
  const focused = focusCard(layout, slot, card)
  return { ...focused, maximized: { slot, card } }
}

function leaf(id: number) {
  return { kind: 'card' as const, id: cardId(id) }
}

/** Lays the column's tools out for a job: `kinds` side by side, the second under the first. */
export function layOutTools(layout: Layout, slot: Slot, kinds: readonly ToolKind[]): Layout {
  const tools = toolsAt(layout, slot)
  const column = columnAt(layout, slot)
  if (!column || kinds.length === 0) return layout
  let next = layout.nextTabId
  const existing = toolTabs(tools).map(({ tab }) => tab)
  const wanted = kinds.map(
    (kind) => existing.find((tab) => tab.kind === kind) ?? { id: tabId(next++), kind },
  )
  const rest = existing.filter((tab) => !wanted.includes(tab))
  const [lead, ...others] = wanted
  if (!lead) return layout

  // The first kind's card takes the tools the preset doesn't name, so no tab is lost.
  let first = createStrip(lead)
  for (const tab of rest) first = insertTab(first, tab)
  first = { ...first, active: 0 }
  const strips: Partial<Record<CardId, TabStrip>> = { [cardId(1)]: first }
  others.forEach((tab, index) => {
    strips[cardId(index + 2)] = createStrip(tab)
  })
  const side =
    others.length === 0
      ? leaf(1)
      : {
          kind: 'split' as const,
          axis: 'column' as const,
          children: [leaf(1), ...others.map((_, index) => leaf(index + 2))],
          sizes: wanted.map(() => 1 / wanted.length),
        }
  const tree: CardTree = {
    root: { kind: 'split', axis: 'row', children: [leaf(0), side], sizes: [0.5, 0.5] },
    nextId: wanted.length + 1,
  }
  const arranged = setTools({ ...layout, nextTabId: next }, slot, {
    ...tools,
    tree,
    strips,
    arranged: true,
  })
  return {
    ...setColumn(arranged, slot, { ...column, card: cardId(1) }),
    focused: slot,
    maximized: null,
  }
}
