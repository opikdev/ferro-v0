import { create } from 'zustand'

import {
  chooseKind,
  closeCard,
  closeTab,
  createLayout,
  evenSplit,
  type Layout,
  moveTab,
  openTab,
  resizeSplit,
  selectTab,
  splitCard,
  toggleMaximized,
} from './layout'
import type { CardKind, TabId } from './tabs'
import type { Axis, CardId } from './tree'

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
}

export const useLayout = create<Layout & LayoutActions>()((set) => ({
  ...createLayout(),
  split: (card, axis) => set((layout) => splitCard(layout, card, axis)),
  close: (card) => set((layout) => closeCard(layout, card)),
  toggleMaximized: (card) => set((layout) => toggleMaximized(layout, card)),
  openTab: (card) => set((layout) => openTab(layout, card)),
  selectTab: (card, tab) => set((layout) => selectTab(layout, card, tab)),
  closeTab: (card, tab) => set((layout) => closeTab(layout, card, tab)),
  chooseKind: (card, tab, kind) => set((layout) => chooseKind(layout, card, tab, kind)),
  moveTab: (tab, target, index) => set((layout) => moveTab(layout, tab, target, index)),
  resize: (path, divider, boundary, min) =>
    set((layout) => resizeSplit(layout, path, divider, boundary, min)),
  even: (path, divider) => set((layout) => evenSplit(layout, path, divider)),
}))
