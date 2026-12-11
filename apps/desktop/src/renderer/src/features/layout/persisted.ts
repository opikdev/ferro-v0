import type { ThreadId } from '@ferro/protocol'

import { CARD_KINDS } from './kinds'
import { createLayout, type Layout } from './layout'
import { type CardKind, DRAFT, PICKER, type Tab, type TabContent, type TabStrip } from './tabs'
import { cardIds, type LayoutNode } from './tree'

/** What is kept between launches: not the maximized card, which always opens restored. */
export type StoredLayout = Omit<Layout, 'maximized'>

/** Bump when `StoredLayout` changes shape, and teach `migrateLayout` the old one. */
export const STORAGE_VERSION = 3

const THREADS_KEY = 'ferro.threads'

export function storedLayout({ tree, strips, focused, anchor, nextTabId }: Layout): StoredLayout {
  return { tree, strips, focused, anchor, nextTabId }
}

/**
 * Before version 3 every Thread tab showed one global thread, kept with the threads. That thread
 * goes to the first Thread tab; later ones become pickers, and the rest follow it.
 */
export function migrateLayout(stored: unknown, version: number, old?: ThreadId | null): unknown {
  if (version >= STORAGE_VERSION || !isRecord(stored) || !isRecord(stored.strips)) return stored
  const current = old === undefined ? oldCurrent() : old
  let bound = false
  const strips = Object.fromEntries(
    Object.entries(stored.strips).map(([card, strip]) => {
      if (!isRecord(strip) || !Array.isArray(strip.tabs)) return [card, strip]
      const tabs = strip.tabs.map((tab: unknown) => {
        if (!isRecord(tab)) return tab
        let content: TabContent = PICKER
        if (tab.kind === 'thread' && !bound) {
          bound = true
          content = current === null ? DRAFT : { kind: 'thread', ref: { thread: current } }
        } else if (isKind(tab.kind) && tab.kind !== 'thread') {
          content = { kind: tab.kind, ref: 'follow' }
        }
        return { id: tab.id, ...content }
      })
      return [card, { ...strip, tabs }]
    }),
  )
  const cards = cardsOf(stored.tree)
  return { ...stored, strips, focused: cards[0] ?? 0, anchor: current }
}

/** A stored layout as the app can use it; anything malformed gives a fresh one, never a blank. */
export function restoreLayout(stored: unknown): Layout {
  return isStoredLayout(stored) ? { ...stored, maximized: null } : createLayout()
}

function oldCurrent(): ThreadId | null {
  try {
    const raw = localStorage.getItem(THREADS_KEY)
    const parsed: unknown = raw === null ? null : JSON.parse(raw)
    const current = isRecord(parsed) && isRecord(parsed.state) ? parsed.state.current : null
    return typeof current === 'string' ? current : null
  } catch {
    return null
  }
}

function cardsOf(tree: unknown): unknown[] {
  return isRecord(tree) && isNode(tree.root) ? cardIds(tree.root) : []
}

function isStoredLayout(value: unknown): value is StoredLayout {
  if (!isRecord(value) || !isRecord(value.tree) || !isRecord(value.strips)) return false
  if (typeof value.tree.nextId !== 'number' || typeof value.nextTabId !== 'number') return false
  if (!isNode(value.tree.root)) return false
  const cards = cardIds(value.tree.root)
  const strips = value.strips
  return (
    new Set(cards).size === cards.length &&
    cards.every((card) => isStrip(strips[card])) &&
    cards.some((card) => card === value.focused) &&
    (value.anchor === null || typeof value.anchor === 'string')
  )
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
  if (!isRecord(value) || typeof value.id !== 'number') return false
  const { kind, ref } = value
  if (kind !== null && !isKind(kind)) return false
  if (ref === null || ref === 'follow') return true
  return isRecord(ref) && typeof ref.thread === 'string'
}

function isKind(value: unknown): value is CardKind {
  return CARD_KINDS.some((kind) => kind === value)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
