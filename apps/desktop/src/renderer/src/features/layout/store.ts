import type { ThreadId } from '@ferro/protocol'
import { create } from 'zustand'
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware'

import {
  bindNewScreen,
  cardOfTab,
  closeAllTools,
  closeCard,
  closeColumn,
  closeOtherTabs,
  closeTab,
  closeTabsAfter,
  columnAt,
  createLayout,
  evenSplit,
  focusCard,
  focusedColumn,
  focusSlot,
  type Layout,
  type NewView,
  layOutTools,
  moveTab,
  moveTabBeside,
  moveThreadCard,
  openNewScreen,
  openThread,
  type Placement,
  pruneTools,
  releaseThreads,
  restoreColumns,
  resizeColumns,
  resizeSplit,
  selectTab,
  showTool,
  type Slot,
  addPickerTab,
  pickTool,
  setNewView,
  splitCard,
  THREAD_CARD,
  toggleMaximized,
  toolCards,
  toolsAt,
  toolsKey,
} from './columns'
import { MOTION_MS } from './motion'
import {
  migrateLayout,
  restoreLayout,
  STORAGE_VERSION,
  type StoredLayout,
  storedLayout,
} from './persisted'
import { PRESETS, type Preset } from './presets'
import {
  type Area,
  type ColumnView,
  COLUMN_MIN_PX,
  columnView,
  columnWidths,
  fitsNewCard,
  fitsTwoColumns,
  GAP_PX,
} from './room'
import { activeTab, type TabId, type ToolKind } from './tabs'
import { type Axis, type CardId, cardId, cardIds, type Side } from './tree'

/** A card easing in or out; a closing card stays in the tree until its motion ends. */
type Motion = { kind: 'open' | 'close'; key: string; card: CardId } | null

/** How many closed tabs ⇧⌘T can bring back. */
const CLOSED_KEPT = 10

interface LayoutView {
  motion: Motion
  /** Set while a divider is dragged, so cards follow the pointer without easing. */
  resizing: boolean
  /** Closed tool tabs, newest last, with the column (by `toolsKey`) each was in. */
  closed: readonly { key: string; kind: ToolKind }[]
  /** The workspace's size, which decides what fits. */
  area: Area | null
  /** Tabs by when they were last on screen, latest last, so the heavy ones can be let go. */
  recent: readonly TabId[]
  /** A folded tab the user chose, by column. */
  picked: Readonly<Partial<Record<string, TabId>>>
  /** The column whose tools show in a sheet over its thread. */
  sheet: string | null
  /** Where the user was before the new-thread screen took the column, to go back on Esc. */
  returnTo: Pick<Layout, 'columns' | 'focused'> | null
  /** Derived: each column's width as it lays out, whether it shows, and what it draws. */
  widths: readonly (number | null)[]
  shown: readonly boolean[]
  views: readonly ColumnView[]
}

interface LayoutActions {
  focus: (slot: Slot, card: CardId) => void
  focusSlot: (slot: Slot) => void
  /** Shows `thread` in the focused column, or beside it when two thread cards fit. */
  openThread: (thread: ThreadId, where?: Placement) => void
  /** Shows `thread` in the column at `slot`, or beside the one there is. */
  openThreadAt: (thread: ThreadId, where: Slot | 'beside') => void
  /** Whether two thread cards fit side by side. */
  fitsBeside: () => boolean
  newScreen: () => void
  bindNewScreen: (thread: ThreadId) => void
  /** Leaves the new-thread screen the user is in, for where they were, unless it is all there is. */
  closeNewScreen: () => void
  closeColumn: (slot: Slot) => void
  releaseThreads: (threads: readonly ThreadId[]) => void
  /** Lets go of tools kept for threads that are gone or long unseen. */
  pruneTools: (exists: (thread: ThreadId) => boolean) => void
  /** Brings a tool of `kind` up in the focused column, or `slot`; `auto` respects the user's arrangement. */
  show: (kind: ToolKind | null, options?: { slot?: Slot; auto?: boolean }) => void
  /** Opens a card beside `card` to pick a tool in. */
  splitCard: (slot: Slot, card: CardId, axis: Axis) => void
  setNewView: (view: NewView) => void
  /** Adds a tab to `card` to pick a tool in. */
  addPickerTab: (slot: Slot, card: CardId) => void
  pickTool: (slot: Slot, tab: TabId, kind: ToolKind) => void
  selectTab: (slot: Slot, card: CardId, tab: TabId) => void
  closeTab: (slot: Slot, tab: TabId) => void
  closeOthers: (slot: Slot, card: CardId, tab: TabId) => void
  closeAfter: (slot: Slot, card: CardId, tab: TabId) => void
  closeCard: (slot: Slot, card: CardId) => void
  closeAllTools: (slot: Slot) => void
  moveTab: (slot: Slot, tab: TabId, target: CardId, index: number) => void
  moveTabBeside: (slot: Slot, tab: TabId, beside: CardId, axis: Axis, side?: Side) => void
  moveThreadCard: (slot: Slot, beside: CardId, axis: Axis, side: Side) => void
  reopenClosed: () => void
  /** ⌘W: the focused tool tab, or the focused thread's column when there are two. */
  closeFocusedTab: () => void
  resize: (
    slot: Slot,
    path: readonly number[],
    divider: number,
    boundary: number,
    min: number,
  ) => void
  even: (slot: Slot, path: readonly number[], divider: number) => void
  resizeColumns: (share: number) => void
  evenColumns: () => void
  setResizing: (resizing: boolean) => void
  setArea: (area: Area) => void
  toggleMaximized: (slot: Slot, card: CardId) => void
  applyPreset: (preset: Preset) => void
  setSheet: (slot: Slot, open: boolean) => void
}

export type LayoutStore = Layout & LayoutView & LayoutActions

function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Runs after the browser has painted the current frame, so a CSS transition starts from it. */
function afterPaint(run: () => void): void {
  requestAnimationFrame(() => requestAnimationFrame(run))
}

const STORAGE_KEY = 'ferro.layout'
/** Layout changes come in bursts, a divider drag above all; this writes the last of each. */
const WRITE_DELAY_MS = 250

const debouncedStorage: StateStorage = {
  getItem: (key) => localStorage.getItem(key),
  setItem: (() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let write: (() => void) | undefined
    // A reload or quit inside the delay still keeps the last change.
    const flush = () => write?.()
    return (key: string, value: string) => {
      clearTimeout(timer)
      write = () => {
        clearTimeout(timer)
        window.removeEventListener('pagehide', flush)
        localStorage.setItem(key, value)
      }
      window.addEventListener('pagehide', flush)
      timer = setTimeout(write, WRITE_DELAY_MS)
    }
  })(),
  removeItem: (key) => localStorage.removeItem(key),
}

/** How many tabs `recent` remembers. */
const RECENT_KEPT = 50

/** The tool sheet, as a card for focus and places. */
export const SHEET_CARD = cardId(-1)

/** What each column draws at the workspace's size. */
function derive(
  state: Layout & Pick<LayoutView, 'area' | 'picked'>,
): Pick<LayoutView, 'widths' | 'shown' | 'views'> {
  const { widths, shown } = columnWidths(state, state.area)
  const views = state.columns.map((column, index) => {
    const slot: Slot = index === 1 ? 1 : 0
    const key = toolsKey(column.thread)
    return columnView(
      toolsAt(state, slot),
      widths[index] ?? null,
      state.picked[key] ?? null,
      column.card,
    )
  })
  return { widths, shown, views }
}

/** The tab a card shows now, as drawn: folded tabs included, the sheet as its own card. */
export function shownTab(state: LayoutStore, slot: Slot, card: CardId): TabId | undefined {
  const view = state.views[slot]
  const strip = card === SHEET_CARD ? view?.sheet : view?.strips[card]
  return strip ? activeTab(strip).id : undefined
}

/** `recent` with the tabs on screen moved to the end. */
function seen(state: LayoutStore): readonly TabId[] {
  const shown = state.views.flatMap((view, index) => {
    if (!state.shown[index]) return []
    const tabs = Object.values(view.strips).flatMap((strip) => (strip ? [activeTab(strip).id] : []))
    const key = toolsKey(state.columns[index]?.thread ?? null)
    return view.sheet && state.sheet === key ? [...tabs, activeTab(view.sheet).id] : tabs
  })
  const { recent } = state
  if (shown.every((tab, index) => recent.at(index - shown.length) === tab)) return recent
  return [...recent.filter((tab) => !shown.includes(tab)), ...shown].slice(-RECENT_KEPT)
}

export const useLayout = create<LayoutStore>()(
  persist(
    (set, get) => {
      let closing: ReturnType<typeof setTimeout> | undefined

      /** Sets state and what follows from it: each column's view, and the tabs seen. */
      const commit = (partial: Partial<LayoutStore>) => {
        const next = { ...get(), ...partial }
        const derived = derive(next)
        set({ ...partial, ...derived, recent: seen({ ...next, ...derived }) })
      }

      /** Finishes a running motion at once, so every action starts from the final layout. */
      const settleMotion = () => {
        clearTimeout(closing)
        const { motion } = get()
        if (!motion) return
        if (motion.kind === 'close') {
          const slot = slotOfKey(get(), motion.key)
          commit({
            ...(slot === undefined ? {} : closeCard(get(), slot, motion.card)),
            motion: null,
          })
        } else commit({ motion: null })
      }

      /** Applies a change; a card it adds eases in from nothing. */
      const update = (change: (layout: Layout) => Layout, extra: Partial<LayoutView> = {}) => {
        settleMotion()
        const layout = get()
        const next = change(layout)
        if (next === layout && Object.keys(extra).length === 0) return
        const added = addedCard(layout, next)
        if (added === undefined || reducedMotion()) {
          commit({ ...next, ...extra })
          return
        }
        commit({ ...next, ...extra, motion: { kind: 'open', ...added } })
        afterPaint(() => {
          const motion = get().motion
          if (motion?.card === added.card && motion.key === added.key) commit({ motion: null })
        })
      }

      const remember = (key: string, kind: ToolKind | null) => {
        if (kind === null) return
        set(({ closed }) => ({ closed: [...closed, { key, kind }].slice(-CLOSED_KEPT) }))
      }

      // Brings `tab` into sight: out of room beside the thread it shows in the sheet; folded, on
      // the card hosting it.
      const reveal = (slot: Slot, tab: TabId) => {
        const view = get().views[slot]
        if (!view) return
        const key = keyAt(slot)
        const picked = { ...get().picked, [key]: tab }
        if (view.sheet) {
          commit({ picked, sheet: key })
          return
        }
        const host = Object.entries(view.strips).find(([, strip]) =>
          strip?.tabs.some((each) => each.id === tab),
        )?.[0]
        if (view.folded.has(tab) && host !== undefined)
          commit({ picked, ...focusCard(get(), slot, cardId(Number(host))) })
      }

      const keyAt = (slot: Slot) => toolsKey(columnAt(get(), slot)?.thread ?? null)

      const close = (slot: Slot, card: CardId) => {
        settleMotion()
        const layout = get()
        const tools = toolsAt(layout, slot)
        if (card === THREAD_CARD || !toolCards(tools).includes(card)) return
        for (const tab of tools.strips[card]?.tabs ?? []) remember(keyAt(slot), tab.kind)
        if (reducedMotion() || !get().shown[slot]) {
          commit(closeCard(layout, slot, card))
          return
        }
        commit({ motion: { kind: 'close', key: keyAt(slot), card } })
        closing = setTimeout(settleMotion, MOTION_MS)
      }

      const closeOne = (slot: Slot, tab: TabId) => {
        const layout = get()
        const tools = toolsAt(layout, slot)
        const card = cardOfTab(tools, tab)
        const strip = card === undefined ? undefined : tools.strips[card]
        const leaving = strip?.tabs.find((each) => each.id === tab)
        if (card === undefined || !strip || !leaving) return
        // A card's last tab closes the card, which eases out like any other.
        if (strip.tabs.length === 1) {
          close(slot, card)
          return
        }
        remember(keyAt(slot), leaving.kind)
        update((current) => closeTab(current, slot, card, tab))
      }

      const widthAt = (slot: Slot) => get().widths[slot] ?? null

      return {
        ...createLayout(),
        motion: null,
        resizing: false,
        closed: [],
        area: null,
        recent: [],
        picked: {},
        sheet: null,
        returnTo: null,
        widths: [null],
        shown: [true],
        views: [],
        focus: (slot, card) => {
          const layout = get()
          if (card === SHEET_CARD) {
            if (layout.focused !== slot) commit(focusSlot(layout, slot))
            return
          }
          const next = focusCard(layout, slot, card)
          if (next !== layout) commit(next)
        },
        focusSlot: (slot) => update((layout) => focusSlot(layout, slot)),
        openThread: (thread, where) => {
          const place = where === 'beside' && !fitsTwoColumns(get().area) ? 'focused' : where
          update((layout) => openThread(layout, thread, place))
        },
        openThreadAt: (thread, where) => {
          if (where === 'beside') get().openThread(thread, 'beside')
          else update((layout) => openThread(focusSlot(layout, where), thread))
        },
        fitsBeside: () => fitsTwoColumns(get().area),
        newScreen: () => {
          const { columns, focused } = get()
          const from = focusedColumn(get()).thread
          update(openNewScreen, from === null ? {} : { returnTo: { columns, focused } })
        },
        bindNewScreen: (thread) =>
          update((layout) => bindNewScreen(layout, thread), { returnTo: null }),
        closeNewScreen: () => {
          const layout = get()
          if (focusedColumn(layout).thread !== null) return
          const back = get().returnTo
          if (back !== null)
            update((current) => restoreColumns(current, back.columns, back.focused), {
              returnTo: null,
            })
        },
        closeColumn: (slot) => update((layout) => closeColumn(layout, slot)),
        releaseThreads: (threads) => {
          update((layout) => releaseThreads(layout, threads), {
            returnTo: keptColumns(get().returnTo, threads),
            closed: get().closed.filter((entry) => !threads.includes(entry.key)),
          })
        },
        pruneTools: (exists) => {
          const layout = get()
          const next = pruneTools(layout, exists)
          if (next !== layout) commit(next)
        },
        show: (kind, { slot = get().focused, auto = false } = {}) => {
          const tools = toolsAt(get(), slot)
          const place = fitsNewCard(tools, kind, widthAt(slot)) ? 'card' : 'tab'
          update((layout) => showTool(layout, slot, kind, place, auto))
          if (auto) return
          const shown = cardAndTab(get(), slot, kind)
          if (shown) reveal(slot, shown.tab)
        },
        setNewView: (view) => update((layout) => setNewView(layout, view)),
        splitCard: (slot, card, axis) => {
          update((layout) => splitCard(layout, slot, card, axis))
          const shown = cardAndTab(get(), slot, null)
          if (shown) reveal(slot, shown.tab)
        },
        addPickerTab: (slot, card) => {
          update((layout) => addPickerTab(layout, slot, card))
          const shown = cardAndTab(get(), slot, null)
          if (shown) reveal(slot, shown.tab)
        },
        pickTool: (slot, tab, kind) => {
          update((layout) => pickTool(layout, slot, tab, kind))
          const shown = cardAndTab(get(), slot, kind)
          if (shown) reveal(slot, shown.tab)
        },
        selectTab: (slot, card, tab) => {
          const layout = get()
          const tools = toolsAt(layout, slot)
          const owner = cardOfTab(tools, tab)
          if (owner === undefined) return
          const key = keyAt(slot)
          const { [key]: _picked, ...others } = get().picked
          const away = owner !== card
          update((current) => selectTab(current, slot, owner, tab), {
            picked: away ? { ...others, [key]: tab } : others,
          })
          // The tab's own card is out of sight, so the card it shows in keeps focus.
          if (away && card !== SHEET_CARD) commit(focusCard(get(), slot, card))
        },
        closeTab: closeOne,
        closeOthers: (slot, card, keep) => {
          const strip = toolsAt(get(), slot).strips[card]
          for (const tab of strip?.tabs ?? []) if (tab.id !== keep) remember(keyAt(slot), tab.kind)
          update((layout) => closeOtherTabs(layout, slot, card, keep))
        },
        closeAfter: (slot, card, after) => {
          const tabs = toolsAt(get(), slot).strips[card]?.tabs ?? []
          const at = tabs.findIndex((each) => each.id === after)
          for (const tab of tabs.slice(at + 1)) remember(keyAt(slot), tab.kind)
          update((layout) => closeTabsAfter(layout, slot, card, after))
        },
        closeCard: close,
        closeAllTools: (slot) => {
          for (const { kind } of Object.values(toolsAt(get(), slot).strips).flatMap(
            (strip) => strip?.tabs ?? [],
          ))
            remember(keyAt(slot), kind)
          update((layout) => closeAllTools(layout, slot), { sheet: null })
        },
        moveTab: (slot, tab, target, index) =>
          update((layout) => moveTab(layout, slot, tab, target, index)),
        moveTabBeside: (slot, tab, beside, axis, side) =>
          update((layout) => moveTabBeside(layout, slot, tab, beside, axis, side)),
        moveThreadCard: (slot, beside, axis, side) =>
          update((layout) => moveThreadCard(layout, slot, beside, axis, side)),
        reopenClosed: () => {
          const key = keyAt(get().focused)
          const at = get().closed.findLastIndex((entry) => entry.key === key)
          const last = get().closed[at]
          if (!last) return
          set(({ closed }) => ({ closed: closed.toSpliced(at, 1) }))
          get().show(last.kind)
        },
        closeFocusedTab: () => {
          const state = get()
          const slot = state.focused
          const column = focusedColumn(state)
          const sheetOpen = state.sheet === keyAt(slot) && state.views[slot]?.sheet
          if (sheetOpen) {
            closeOne(slot, activeTab(sheetOpen).id)
            return
          }
          if (column.card === THREAD_CARD) {
            if (state.columns.length > 1) update((layout) => closeColumn(layout, slot))
            return
          }
          const tab = shownTab(state, slot, column.card)
          if (tab !== undefined) closeOne(slot, tab)
        },
        resize: (slot, path, divider, boundary, min) =>
          commit(resizeSplit(get(), slot, path, divider, boundary, min)),
        even: (slot, path, divider) => update((layout) => evenSplit(layout, slot, path, divider)),
        resizeColumns: (share) => {
          const width = get().area?.width
          const min = width ? COLUMN_MIN_PX / (width - GAP_PX) : 0
          const layout = get()
          const next = resizeColumns(layout, share, min)
          if (next !== layout) commit(next)
        },
        evenColumns: () => update((layout) => resizeColumns(layout, 0.5, 0)),
        setResizing: (resizing) => set({ resizing }),
        setArea: (area) => {
          const current = get().area
          if (current?.width !== area.width || current.height !== area.height) commit({ area })
        },
        toggleMaximized: (slot, card) => update((layout) => toggleMaximized(layout, slot, card)),
        applyPreset: (preset) =>
          update((layout) => layOutTools(layout, layout.focused, PRESETS[preset].kinds)),
        setSheet: (slot, open) => {
          const key = keyAt(slot)
          if (open) commit({ sheet: key, ...focusSlot(get(), slot) })
          else if (get().sheet === key)
            commit({ sheet: null, ...focusCard(get(), slot, THREAD_CARD) })
        },
      }
    },
    {
      name: STORAGE_KEY,
      version: STORAGE_VERSION,
      storage: createJSONStorage(() => debouncedStorage),
      partialize: (layout): StoredLayout => storedLayout(layout),
      migrate: (stored, version) => migrateLayout(stored, version),
      merge: (stored, current) => {
        const restored = { ...current, ...restoreLayout(stored) }
        return { ...restored, ...derive(restored) }
      },
    },
  ),
)

function slotOfKey(layout: Layout, key: string): Slot | undefined {
  const at = layout.columns.findIndex((column) => toolsKey(column.thread) === key)
  return at === 0 || at === 1 ? at : undefined
}

/** The tool card a change added, in whichever column it was. */
function addedCard(before: Layout, after: Layout): { key: string; card: CardId } | undefined {
  for (const [index, column] of after.columns.entries()) {
    const slot: Slot = index === 1 ? 1 : 0
    const key = toolsKey(column.thread)
    const was = before.tools[key]
    if (!was) continue
    const old = cardIds(was.tree.root)
    const card = cardIds(toolsAt(after, slot).tree.root).find((each) => !old.includes(each))
    if (card !== undefined) return { key, card }
  }
  return undefined
}

function cardAndTab(
  layout: Layout,
  slot: Slot,
  kind: ToolKind | null,
): { card: CardId; tab: TabId } | undefined {
  const tools = toolsAt(layout, slot)
  for (const card of toolCards(tools)) {
    const tab = tools.strips[card]?.tabs.find((each) => each.kind === kind)
    if (tab) return { card, tab: tab.id }
  }
  return undefined
}

/**
 * Whether `card` can split along `axis`: the thread card only to its right, and a new card at
 * the side must keep its room beside the thread. A split down shares the card's own width.
 */
/** The columns to go back to, less the threads let go of; none when nothing is left. */
function keptColumns(
  back: Pick<Layout, 'columns' | 'focused'> | null,
  threads: readonly ThreadId[],
): Pick<Layout, 'columns' | 'focused'> | null {
  if (back === null) return null
  const [first, second] = back.columns.filter(
    (column) => column.thread === null || !threads.includes(column.thread),
  )
  if (!first) return null
  return {
    columns: second ? [first, second] : [first],
    focused: second ? back.focused : 0,
  }
}

/** Whether `card` can split along `axis` now; the new-thread screen has no tool cards to open. */
export function canSplitHere(state: LayoutStore, slot: Slot, card: CardId, axis: Axis): boolean {
  if (state.columns[slot]?.thread === null) return false
  return axis === 'column' || fitsNewCard(toolsAt(state, slot), null, state.widths[slot] ?? null)
}

/** The thread the sidebar marks as the one the user is in; none on the new-thread screen. */
export function useSelectedThread(): ThreadId | null {
  return useLayout((layout) => focusedColumn(layout).thread)
}

/** The thread in the column the user isn't in, when there are two. */
export function useBesideThread(): ThreadId | null {
  return useLayout((layout) =>
    layout.columns.length > 1
      ? (layout.columns[layout.focused === 0 ? 1 : 0]?.thread ?? null)
      : null,
  )
}

/** The threads on screen now: a column too narrow to show is left out. */
export function visibleThreads(state: LayoutStore): ThreadId[] {
  return state.columns.flatMap((column, index) =>
    !state.shown[index] || column.thread === null ? [] : [column.thread],
  )
}
