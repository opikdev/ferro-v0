import type { ThreadId } from '@ferro/protocol'
import { create } from 'zustand'
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware'
import { useShallow } from 'zustand/react/shallow'

import {
  allTabs,
  bindDraft,
  canCloseCard,
  canCloseTab,
  closeCard,
  closeOtherTabs,
  closeTab,
  closeTabsAfter,
  createLayout,
  evenSplit,
  focusCard,
  focusedTab,
  type Layout,
  moveTab,
  moveTabBeside,
  newDraft,
  openTab,
  openThread,
  openThreads,
  type Placement,
  releaseThreads,
  resizeSplit,
  selectTab,
  setTab,
  showKind,
  splitCard,
  stripOf,
  toggleMaximized,
} from './layout'
import { MOTION_MS } from './motion'
import {
  migrateLayout,
  restoreLayout,
  STORAGE_VERSION,
  type StoredLayout,
  storedLayout,
} from './persisted'
import { applyPreset, type Preset } from './presets'
import { type Area, canSplitCard } from './room'
import { activeTab, boundThread, type CardKind, isDraft, type TabContent, type TabId } from './tabs'
import { type Axis, type CardId, cardIds, type Side } from './tree'

/** A card easing in or out; a closing card stays in the tree until its motion ends. */
type Motion = { kind: 'open' | 'close'; card: CardId } | null

/** How many closed tabs ⇧⌘T can bring back. */
const CLOSED_KEPT = 10

interface LayoutView {
  motion: Motion
  /** Set while a divider is dragged, so cards follow the pointer without easing. */
  resizing: boolean
  /** Closed tabs, newest last, with the card each was in. */
  closed: readonly { card: CardId; content: TabContent }[]
  /** The workspace's size, which decides whether a card has room to split. */
  area: Area | null
  /** Tabs by when they were last on screen, latest last, so the heavy ones can be let go. */
  recent: readonly TabId[]
}

interface LayoutActions {
  split: (card: CardId, axis: Axis, content?: TabContent, side?: Side) => void
  close: (card: CardId) => void
  toggleMaximized: (card: CardId) => void
  openTab: (card: CardId, content?: TabContent) => void
  selectTab: (card: CardId, tab: TabId) => void
  closeTab: (card: CardId, tab: TabId) => void
  closeOthers: (card: CardId, tab: TabId) => void
  closeAfter: (card: CardId, tab: TabId) => void
  reopenClosed: () => void
  setTab: (card: CardId, tab: TabId, content: TabContent) => void
  moveTab: (tab: TabId, target: CardId, index: number) => void
  moveTabBeside: (tab: TabId, beside: CardId, axis: Axis, side?: Side) => void
  resize: (path: readonly number[], divider: number, boundary: number, min: number) => void
  even: (path: readonly number[], divider: number) => void
  setResizing: (resizing: boolean) => void
  setArea: (area: Area) => void
  /** Whether `card` has room to split along `axis` for a card showing `adding`. */
  fits: (card: CardId, axis: Axis, adding?: CardKind | null) => boolean
  focus: (card: CardId) => void
  /** Closes the focused card's active tab; the card goes with its last one. */
  closeFocusedTab: () => void
  /** Brings a card of `kind` on screen beside the focused card, opening one if needed. */
  show: (kind: CardKind) => void
  openThread: (thread: ThreadId, where?: Placement) => void
  newDraft: () => void
  bindDraft: (thread: ThreadId) => void
  /** Closes the draft the user is in, unless it is all there is. */
  closeDraft: () => void
  releaseThreads: (threads: readonly ThreadId[], next?: ThreadId) => void
  applyPreset: (preset: Preset) => void
}

type LayoutStore = Layout & LayoutView & LayoutActions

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

/** `recent` with the tabs on screen in `layout` moved to the end. */
function seen(layout: Layout, recent: readonly TabId[]): readonly TabId[] {
  const shown = cardIds(layout.tree.root).flatMap((card) => {
    const strip = stripOf(layout, card)
    return strip ? [activeTab(strip).id] : []
  })
  if (shown.every((tab, index) => recent.at(index - shown.length) === tab)) return recent
  return [...recent.filter((tab) => !shown.includes(tab)), ...shown].slice(-RECENT_KEPT)
}

export const useLayout = create<LayoutStore>()(
  persist(
    (set, get) => {
      let closing: ReturnType<typeof setTimeout> | undefined

      /** Finishes a running motion at once, so every action starts from the final layout. */
      const settleMotion = () => {
        clearTimeout(closing)
        const { motion } = get()
        if (motion?.kind === 'close')
          set((layout) => ({ ...closeCard(layout, motion.card), motion: null }))
        else if (motion) set({ motion: null })
      }

      const fits = (card: CardId, axis: Axis, adding: CardKind | null = null) =>
        canSplitCard(get(), card, axis, get().area, adding)

      /** Applies a change; a card it adds eases in from nothing. */
      const update = (change: (layout: Layout) => Layout) => {
        settleMotion()
        const layout = get()
        const next = change(layout)
        if (next === layout) return
        const before = cardIds(layout.tree.root)
        const added = cardIds(next.tree.root).find((card) => !before.includes(card))
        const recent = seen(next, get().recent)
        if (added === undefined || reducedMotion()) {
          set({ ...next, recent })
          return
        }
        set({ ...next, recent, motion: { kind: 'open', card: added } })
        afterPaint(() => {
          if (get().motion?.card === added) set({ motion: null })
        })
      }

      const remember = (card: CardId, tab: TabId) => {
        const gone = stripOf(get(), card)?.tabs.find((each) => each.id === tab)
        if (!gone || gone.kind === null) return
        const entry = { card, content: { kind: gone.kind, ref: gone.ref } }
        set(({ closed }) => ({ closed: [...closed, entry].slice(-CLOSED_KEPT) }))
      }

      const close = (card: CardId) => {
        settleMotion()
        const layout = get()
        if (!canCloseCard(layout, card)) return
        for (const tab of stripOf(layout, card)?.tabs ?? []) remember(card, tab.id)
        if (reducedMotion()) {
          set(closeCard(layout, card))
          return
        }
        set({ motion: { kind: 'close', card } })
        closing = setTimeout(settleMotion, MOTION_MS)
      }

      const closeOne = (card: CardId, tab: TabId) => {
        const layout = get()
        if (!canCloseTab(layout, card, tab)) return
        // Closing a card's last tab closes the card, which eases out like any other.
        if (stripOf(layout, card)?.tabs.length === 1 && canCloseCard(layout, card)) {
          close(card)
          return
        }
        remember(card, tab)
        update((current) => closeTab(current, card, tab))
      }

      return {
        ...createLayout(),
        motion: null,
        resizing: false,
        closed: [],
        area: null,
        recent: [],
        split: (card, axis, content, side) => {
          if (fits(card, axis, content?.kind ?? null))
            update((layout) => splitCard(layout, card, axis, content, side))
        },
        close,
        toggleMaximized: (card) => update((layout) => toggleMaximized(layout, card)),
        openTab: (card, content) => update((layout) => openTab(layout, card, content)),
        selectTab: (card, tab) => update((layout) => selectTab(layout, card, tab)),
        closeTab: closeOne,
        closeOthers: (card, keep) => {
          for (const tab of stripOf(get(), card)?.tabs ?? [])
            if (tab.id !== keep) remember(card, tab.id)
          update((layout) => closeOtherTabs(layout, card, keep))
        },
        closeAfter: (card, after) => {
          const tabs = stripOf(get(), card)?.tabs ?? []
          const at = tabs.findIndex((each) => each.id === after)
          for (const tab of tabs.slice(at + 1)) remember(card, tab.id)
          update((layout) => closeTabsAfter(layout, card, after))
        },
        reopenClosed: () => {
          const last = get().closed.at(-1)
          if (!last) return
          set(({ closed }) => ({ closed: closed.slice(0, -1) }))
          const thread = boundThread(last.content)
          update((layout) => {
            if (thread !== undefined) return openThread(layout, thread, 'tab')
            const card = stripOf(layout, last.card) ? last.card : layout.focused
            return openTab(layout, card, last.content)
          })
        },
        setTab: (card, tab, content) => update((layout) => setTab(layout, card, tab, content)),
        moveTab: (tab, target, index) => update((layout) => moveTab(layout, tab, target, index)),
        moveTabBeside: (tab, beside, axis, side) => {
          const kind = allTabs(get()).find((each) => each.tab.id === tab)?.tab.kind ?? null
          if (fits(beside, axis, kind))
            update((layout) => moveTabBeside(layout, tab, beside, axis, side))
        },
        resize: (path, divider, boundary, min) =>
          set((layout) => resizeSplit(layout, path, divider, boundary, min)),
        even: (path, divider) => update((layout) => evenSplit(layout, path, divider)),
        setResizing: (resizing) => set({ resizing }),
        setArea: (area) => {
          const current = get().area
          if (current?.width !== area.width || current.height !== area.height) set({ area })
        },
        fits,
        focus: (card) => {
          const layout = get()
          const next = focusCard(layout, card)
          if (next !== layout) set(next)
        },
        show: (kind) =>
          update((layout) => showKind(layout, kind, (card, axis) => fits(card, axis, kind)).layout),
        closeFocusedTab: () => {
          const tab = focusedTab(get())
          if (tab) closeOne(get().focused, tab.id)
        },
        openThread: (thread, where) => {
          // A thread that has no room beside opens as a tab instead.
          const room =
            typeof where === 'object' && 'beside' in where
              ? fits(where.beside, where.axis, 'thread')
              : true
          update((layout) => openThread(layout, thread, room ? where : 'tab'))
        },
        newDraft: () => update(newDraft),
        bindDraft: (thread) => update((layout) => bindDraft(layout, thread)),
        closeDraft: () => {
          const layout = get()
          const tab = focusedTab(layout)
          const lone =
            cardIds(layout.tree.root).length === 1 &&
            stripOf(layout, layout.focused)?.tabs.length === 1
          if (tab && isDraft(tab) && !lone) closeOne(layout.focused, tab.id)
        },
        releaseThreads: (threads, next) =>
          update((layout) => releaseThreads(layout, threads, next)),
        applyPreset: (preset) => update((layout) => applyPreset(layout, preset)),
      }
    },
    {
      name: STORAGE_KEY,
      version: STORAGE_VERSION,
      storage: createJSONStorage(() => debouncedStorage),
      partialize: (layout): StoredLayout => storedLayout(layout),
      migrate: (stored, version) => migrateLayout(stored, version),
      merge: (stored, current) => ({ ...current, ...restoreLayout(stored) }),
    },
  ),
)

/** The thread the sidebar marks as the one the user is in; none while they draft a new one. */
export function useSelectedThread(): ThreadId | null {
  return useLayout((layout) => {
    const tab = focusedTab(layout)
    return tab && isDraft(tab) ? null : layout.anchor
  })
}

/** Threads with a Thread tab somewhere. */
export function useOpenThreads(): readonly ThreadId[] {
  return useLayout(useShallow(openThreads))
}
