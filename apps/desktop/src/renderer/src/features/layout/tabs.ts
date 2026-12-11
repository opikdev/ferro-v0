import type { ThreadId } from '@ferro/protocol'

export type TabId = number & { readonly brand: 'TabId' }
export type CardKind = 'thread' | 'board' | 'changes' | 'files' | 'shell' | 'devServer' | 'preview'

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the one place a number becomes a TabId
export const tabId = (id: number) => id as TabId

/**
 * Which thread a tab shows: its own, or `'follow'` for whichever thread the user is in. A Thread
 * tab with `null` is a draft, the new-thread composer; a picker has `null` too.
 */
export type TabRef = { readonly thread: ThreadId } | 'follow' | null

/** What a tab shows, without its id. */
export interface TabContent {
  /** `null` while the tab still offers the picker. */
  readonly kind: CardKind | null
  readonly ref: TabRef
}

export interface Tab extends TabContent {
  readonly id: TabId
}

export const PICKER: TabContent = { kind: null, ref: null }
export const DRAFT: TabContent = { kind: 'thread', ref: null }

export function threadContent(thread: ThreadId): TabContent {
  return { kind: 'thread', ref: { thread } }
}

/** The thread a Thread tab is bound to; drafts, pickers and companions have none. */
export function boundThread(tab: TabContent): ThreadId | undefined {
  return tab.kind === 'thread' && tab.ref !== null && tab.ref !== 'follow'
    ? tab.ref.thread
    : undefined
}

export function isDraft(tab: TabContent): boolean {
  return tab.kind === 'thread' && tab.ref === null
}

/** One card's tabs: there is always at least one, and exactly one is active. */
export interface TabStrip {
  readonly tabs: readonly [Tab, ...Tab[]]
  readonly active: number
}

export function createStrip(first: Tab): TabStrip {
  return { tabs: [first], active: 0 }
}

export function activeTab(strip: TabStrip): Tab {
  return strip.tabs[strip.active] ?? strip.tabs[0]
}

export function indexOfTab(strip: TabStrip, id: TabId): number | undefined {
  const index = strip.tabs.findIndex((tab) => tab.id === id)
  return index < 0 ? undefined : index
}

/** Adds `tab` at `index` (clamped to the strip, the end by default) and makes it active. */
export function insertTab(strip: TabStrip, tab: Tab, index = strip.tabs.length): TabStrip {
  const at = Math.min(Math.max(index, 0), strip.tabs.length)
  return { tabs: withFirst(strip.tabs.toSpliced(at, 0, tab), tab), active: at }
}

/** Moves `id` into the slot `index` holds now, and makes it active. */
export function moveTab(strip: TabStrip, id: TabId, index: number): TabStrip {
  const from = indexOfTab(strip, id)
  const tab = from === undefined ? undefined : strip.tabs[from]
  if (from === undefined || !tab) return strip
  const rest = strip.tabs.toSpliced(from, 1)
  const at = Math.min(Math.max(index, 0), rest.length)
  return { tabs: withFirst(rest.toSpliced(at, 0, tab), tab), active: at }
}

export function selectTab(strip: TabStrip, id: TabId): TabStrip {
  const index = indexOfTab(strip, id)
  return index === undefined ? strip : { ...strip, active: index }
}

/** Gives tab `id` new content, keeping its place and id. */
export function setTabContent(strip: TabStrip, id: TabId, content: TabContent): TabStrip {
  const index = indexOfTab(strip, id)
  if (index === undefined) return strip
  const tabs = strip.tabs.with(index, { id, kind: content.kind, ref: content.ref })
  return { ...strip, tabs: withFirst(tabs, strip.tabs[0]) }
}

/**
 * Closes `id`, unless it is the last tab or isn't here. Closing the active tab activates the one to
 * its right, or to its left when it was last in the strip.
 */
export function closeTab(strip: TabStrip, id: TabId): TabStrip | undefined {
  const index = indexOfTab(strip, id)
  if (index === undefined || strip.tabs.length === 1) return undefined
  const tabs = strip.tabs.toSpliced(index, 1)
  const active =
    index < strip.active || strip.active === tabs.length ? strip.active - 1 : strip.active
  return { tabs: withFirst(tabs, strip.tabs[0]), active }
}

/** Restates a non-empty array's type after an edit that cannot have emptied it. */
function withFirst(tabs: readonly Tab[], fallback: Tab): readonly [Tab, ...Tab[]] {
  const [first = fallback, ...rest] = tabs
  return [first, ...rest]
}
