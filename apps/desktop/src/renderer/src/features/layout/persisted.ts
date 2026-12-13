import type { ThreadId } from '@ferro/protocol'

import {
  type Column,
  createLayout,
  createTools,
  type Layout,
  THREAD_CARD,
  type Tools,
  toolsKey,
} from './columns'
import { isToolKind } from './kinds'
import { createStrip, insertTab, type Tab, type TabStrip, tabId, type ToolKind } from './tabs'
import { appendCard, type CardId, cardId, cardIds, createTree, type LayoutNode } from './tree'

/** What is kept between launches: not the maximized card, which always opens restored. */
export type StoredLayout = Omit<Layout, 'maximized'>

/** Bump when `StoredLayout` changes shape, and teach `migrateLayout` the old one. */
export const STORAGE_VERSION = 5

/** Version 4 called the Tasks tool `board`. */
function renameTasks(stored: unknown): unknown {
  return JSON.parse(JSON.stringify(stored ?? null), (key: string, value: unknown) =>
    key === 'kind' && value === 'board' ? 'tasks' : value,
  )
}

export function storedLayout({ columns, focused, split, tools, nextTabId }: Layout): StoredLayout {
  return { columns, focused, split, tools, nextTabId }
}

/**
 * Version 3 was one free tree of cards whose tool tabs followed the thread the user was in. That
 * thread becomes the first column with those tools; a second Thread tab becomes the column beside
 * it; a draft becomes the new-thread screen; anything pinned to another thread is let go.
 */
export function migrateLayout(saved: unknown, version: number, now = Date.now()): unknown {
  if (version >= STORAGE_VERSION) return saved
  const stored = renameTasks(saved)
  if (version === 4) return stored
  if (version < 3 || !isRecord(stored) || !isRecord(stored.strips) || !isRecord(stored.tree))
    return createLayout()
  const { root } = stored.tree
  const old = stored.strips
  if (!isNode(root)) return createLayout()
  const strips = cardIds(root).flatMap((card) => {
    const strip = old[card]
    if (!isRecord(strip) || !Array.isArray(strip.tabs)) return []
    const active = typeof strip.active === 'number' ? strip.active : 0
    return [{ active, tabs: strip.tabs.filter(isRecord) }]
  })
  const threads = strips.flatMap(({ tabs }) =>
    tabs.flatMap((tab) => (tab.kind === 'thread' ? [boundOf(tab.ref)] : [])),
  )
  const anchor = typeof stored.anchor === 'string' ? stored.anchor : null
  const first = anchor ?? threads.find((thread) => thread !== null) ?? null
  const beside = threads.find((thread): thread is ThreadId => thread !== null && thread !== first)

  let next = typeof stored.nextTabId === 'number' ? stored.nextTabId : 0
  let tree = createTree()
  const madeStrips: Partial<Record<CardId, TabStrip>> = {}
  const taken = new Set<ToolKind>()
  for (const { active, tabs } of strips) {
    const following = tabs.flatMap((tab): Tab[] => {
      const kind = tab.kind
      if (tab.ref !== 'follow' || !isToolKind(kind) || taken.has(kind)) return []
      taken.add(kind)
      return [{ id: tabId(typeof tab.id === 'number' ? tab.id : next++), kind }]
    })
    const [lead, ...rest] = following
    if (!lead) continue
    let made = createStrip(lead)
    for (const tab of rest) made = insertTab(made, tab)
    const at = following.findIndex((tab) => tab.id === tabs[active]?.id)
    const added = appendCard(tree)
    tree = added.tree
    madeStrips[added.card] = { ...made, active: Math.max(at, 0) }
  }
  const tools: Tools = { ...createTools(now), tree, strips: madeStrips, arranged: true }

  const columns: Column[] = [{ thread: first, card: THREAD_CARD }]
  if (beside !== undefined) columns.push({ thread: beside, card: THREAD_CARD })
  const none = cardIds(tools.tree.root).length === 1
  return {
    columns,
    focused: 0,
    split: 0.5,
    tools: none ? {} : { [toolsKey(first)]: tools },
    nextTabId: next,
  }
}

/** A stored layout as the app can use it; anything malformed gives a fresh one, never a blank. */
export function restoreLayout(stored: unknown): Layout {
  if (!isRecord(stored) || !Array.isArray(stored.columns) || !isRecord(stored.tools))
    return createLayout()
  const { nextTabId, split, focused } = stored
  if (typeof nextTabId !== 'number' || typeof split !== 'number' || !(split > 0 && split < 1))
    return createLayout()
  // The new-thread screen once had tool cards; it has none now.
  const tools = Object.fromEntries(
    Object.entries(stored.tools).flatMap(([key, value]) =>
      key !== toolsKey(null) && isTools(value) ? [[key, value]] : [],
    ),
  )
  const columns = stored.columns.flatMap((column: unknown): Column[] => {
    if (!isRecord(column)) return []
    const { thread } = column
    if (thread !== null && typeof thread !== 'string') return []
    const kept = tools[toolsKey(thread)]
    const card = typeof column.card === 'number' ? cardId(column.card) : THREAD_CARD
    const there = kept !== undefined && cardIds(kept.tree.root).includes(card)
    return [{ thread, card: there ? card : THREAD_CARD }]
  })
  if (columns.length > 2) return createLayout()
  // The new-thread screen never shares the window: beside a thread, it goes.
  const [first, second] =
    columns.length === 2 ? columns.filter((column) => column.thread !== null) : columns
  if (!first || (second && second.thread === first.thread)) return createLayout()
  return {
    columns: second ? [first, second] : [first],
    focused: focused === 1 && second ? 1 : 0,
    split,
    tools,
    maximized: null,
    nextTabId,
  }
}

function boundOf(ref: unknown): ThreadId | null {
  return isRecord(ref) && typeof ref.thread === 'string' ? ref.thread : null
}

/** A thread's tools: the thread card among them, one tab per kind, ids unique. */
function isTools(value: unknown): value is Tools {
  if (!isRecord(value) || !isRecord(value.tree) || !isRecord(value.strips)) return false
  if (typeof value.arranged !== 'boolean' || typeof value.seen !== 'number') return false
  const { root, nextId } = value.tree
  if (typeof nextId !== 'number' || !isNode(root)) return false
  const cards = cardIds(root)
  const { strips } = value
  const toolCards = cards.filter((card) => card !== THREAD_CARD)
  const tabs = toolCards.flatMap((card) => {
    const strip = strips[card]
    return isStrip(strip) ? strip.tabs : []
  })
  return (
    cards.includes(THREAD_CARD) &&
    new Set(cards).size === cards.length &&
    toolCards.every((card) => isStrip(strips[card])) &&
    unique(tabs.flatMap((tab) => tab.kind ?? [])) &&
    new Set(tabs.map((tab) => tab.id)).size === tabs.length
  )
}

function unique(values: readonly unknown[]): boolean {
  return new Set(values).size === values.length
}

function isNode(value: unknown): value is LayoutNode {
  if (!isRecord(value)) return false
  if (value.kind === 'card') return typeof value.id === 'number'
  if (value.kind !== 'split' || (value.axis !== 'row' && value.axis !== 'column')) return false
  const { children, sizes } = value
  return (
    Array.isArray(children) &&
    Array.isArray(sizes) &&
    children.length >= 2 &&
    children.length === sizes.length &&
    sizes.every((size) => typeof size === 'number' && size >= 0) &&
    children.every(isNode)
  )
}

function isStrip(value: unknown): value is TabStrip {
  if (!isRecord(value) || !Array.isArray(value.tabs) || value.tabs.length === 0) return false
  return (
    typeof value.active === 'number' &&
    value.active >= 0 &&
    value.active < value.tabs.length &&
    value.tabs.every(isTab)
  )
}

function isTab(value: unknown): value is Tab {
  return (
    isRecord(value) &&
    typeof value.id === 'number' &&
    (value.kind === null || isToolKind(value.kind))
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
