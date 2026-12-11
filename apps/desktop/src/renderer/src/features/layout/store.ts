import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import {
  chooseKind,
  canCloseCard,
  canCloseTab,
  closeCard,
  closeTab,
  createLayout,
  evenSplit,
  type Layout,
  moveTab,
  openTab,
  resizeSplit,
  selectTab,
  showKind,
  splitCard,
  toggleMaximized,
} from './layout'
import { MOTION_MS } from './motion'
import { activeTab, type CardKind, type TabId } from './tabs'
import { type Axis, type CardId, cardId, cardIds } from './tree'

/** A card easing in or out; a closing card stays in the tree until its motion ends. */
type Motion = { kind: 'open' | 'close'; card: CardId } | null

interface LayoutView {
  /** The card the user last worked in; card commands such as ⌘W act on it. */
  focused: CardId | null
  motion: Motion
  /** Set while a divider is dragged, so cards follow the pointer without easing. */
  resizing: boolean
}

interface LayoutActions {
  split: (card: CardId, axis: Axis) => void
  close: (card: CardId) => void
  toggleMaximized: (card: CardId) => void
  openTab: (card: CardId) => void
  selectTab: (card: CardId, tab: TabId) => void
  closeTab: (card: CardId, tab: TabId) => void
  chooseKind: (card: CardId, tab: TabId, kind: CardKind) => void
  moveTab: (tab: TabId, target: CardId, index: number) => void
  resize: (path: readonly number[], divider: number, boundary: number, min: number) => void
  even: (path: readonly number[], divider: number) => void
  setResizing: (resizing: boolean) => void
  focus: (card: CardId) => void
  /** Closes the focused card's tab, then the card once it has none; never the last card. */
  closeFocusedTab: () => void
  /** Brings a card of `kind` on screen for the focused card, opening one beside it if needed. */
  show: (kind: CardKind) => void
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
/** Bump when `Layout` changes shape, so a stored layout of the old shape is dropped. */
const STORAGE_VERSION = 2

export const useLayout = create<LayoutStore>()(
  persist(
    (set, get) => {
      let closing: ReturnType<typeof setTimeout> | undefined

      /** Finishes a running motion at once, so every action starts from the final layout. */
      const settle = () => {
        clearTimeout(closing)
        const { motion } = get()
        if (motion?.kind === 'close')
          set((layout) => ({ ...closeCard(layout, motion.card), motion: null }))
        else if (motion) set({ motion: null })
      }

      const update = (change: (layout: LayoutStore) => Layout) => {
        settle()
        set(change)
      }

      const close = (card: CardId) => {
        settle()
        const layout = get()
        if (!canCloseCard(layout, card)) return
        if (reducedMotion()) {
          set(closeCard(layout, card))
          return
        }
        set({ motion: { kind: 'close', card } })
        closing = setTimeout(settle, MOTION_MS)
      }

      return {
        ...createLayout(),
        focused: null,
        motion: null,
        resizing: false,
        split: (card, axis) => {
          settle()
          const layout = get()
          const next = splitCard(layout, card, axis)
          if (next === layout) return
          const added = cardId(layout.tree.nextId)
          if (reducedMotion()) {
            set(next)
            return
          }
          set({ ...next, motion: { kind: 'open', card: added } })
          afterPaint(() => {
            if (get().motion?.card === added) set({ motion: null })
          })
        },
        close,
        toggleMaximized: (card) => update((layout) => toggleMaximized(layout, card)),
        openTab: (card) => update((layout) => openTab(layout, card)),
        selectTab: (card, tab) => update((layout) => selectTab(layout, card, tab)),
        closeTab: (card, tab) => {
          if (!canCloseTab(get(), card, tab)) return
          // Closing a card's last tab closes the card, which eases out like any other.
          if (get().strips[card]?.tabs.length === 1) close(card)
          else update((layout) => closeTab(layout, card, tab))
        },
        chooseKind: (card, tab, kind) => update((layout) => chooseKind(layout, card, tab, kind)),
        moveTab: (tab, target, index) => update((layout) => moveTab(layout, tab, target, index)),
        resize: (path, divider, boundary, min) =>
          update((layout) => resizeSplit(layout, path, divider, boundary, min)),
        even: (path, divider) => update((layout) => evenSplit(layout, path, divider)),
        setResizing: (resizing) => set({ resizing }),
        focus: (card) => {
          if (get().focused !== card) set({ focused: card })
        },
        show: (kind) => {
          settle()
          const layout = get()
          const from = layout.focused ?? cardIds(layout.tree.root)[0] ?? cardId(0)
          const shown = showKind(layout, from, kind)
          const added = !cardIds(layout.tree.root).includes(shown.card)
          if (!added || reducedMotion()) {
            set(shown.layout)
            return
          }
          set({ ...shown.layout, motion: { kind: 'open', card: shown.card } })
          afterPaint(() => {
            if (get().motion?.card === shown.card) set({ motion: null })
          })
        },
        closeFocusedTab: () => {
          const { focused, strips, tree } = get()
          const card = focused !== null && strips[focused] ? focused : cardIds(tree.root)[0]
          const strip = card === undefined ? undefined : strips[card]
          if (card === undefined || !strip) return
          const tab = activeTab(strip)
          if (!canCloseTab(get(), card, tab.id)) return
          if (strip.tabs.length === 1) close(card)
          else update((layout) => closeTab(layout, card, tab.id))
        },
      }
    },
    {
      name: STORAGE_KEY,
      version: STORAGE_VERSION,
      partialize: ({ tree, strips, maximized, nextTabId }): Layout => ({
        tree,
        strips,
        maximized,
        nextTabId,
      }),
    },
  ),
)
