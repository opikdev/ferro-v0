import { type Layout, stripOf } from './layout'
import { layoutFrames } from './rects'
import type { CardKind } from './tabs'
import { type Axis, type CardId, canSplit } from './tree'

/** The workspace's size in pixels. */
export interface Area {
  width: number
  height: number
}

/** The space between two cards, which a divider sits in. */
export const GAP_PX = 6

interface Size {
  width: number
  height: number
}

/** The least room each kind stays readable in: a thread's text and composer, a diff, a shell's lines. */
const READABLE: Record<CardKind, Size> = {
  thread: { width: 420, height: 240 },
  changes: { width: 400, height: 200 },
  shell: { width: 360, height: 160 },
  devServer: { width: 360, height: 160 },
  preview: { width: 360, height: 200 },
  files: { width: 320, height: 200 },
  board: { width: 320, height: 200 },
}

/** A card still choosing what to show, and the least any card may be dragged down to. */
const FLOOR: Size = { width: 280, height: 160 }

/** Below this a card is unusable, so the window shows one card at a time; under `FLOOR` so a
 * layout made before the floor rose still shows whole. */
const CRAMPED: Size = { width: 240, height: 160 }

/** The room a card needs to show any of its tabs well. */
export function minSize(kinds: readonly (CardKind | null)[]): Size {
  return kinds.reduce<Size>((most, kind) => {
    const need = kind ? READABLE[kind] : FLOOR
    return { width: Math.max(most.width, need.width), height: Math.max(most.height, need.height) }
  }, FLOOR)
}

/** The smallest a card may be dragged to along `axis`. */
export function minLength(axis: Axis): number {
  return axis === 'row' ? FLOOR.width : FLOOR.height
}

/**
 * Whether `card` can split along `axis` into two cards that each keep their minimum size, the
 * new one showing `adding`. With the workspace not measured yet, only the card count limits it.
 */
export function canSplitCard(
  layout: Layout,
  card: CardId,
  axis: Axis,
  area: Area | null,
  adding: CardKind | null = null,
): boolean {
  if (!canSplit(layout.tree, card)) return false
  if (!area) return true
  const frame = layoutFrames(layout.tree.root, { hidden: null, maximized: null }).cards.find(
    (each) => each.card === card,
  )
  if (!frame) return false
  const width = frame.rect.w * area.width
  const height = frame.rect.h * area.height
  const kept = minSize(stripOf(layout, card)?.tabs.map((tab) => tab.kind) ?? [])
  const added = minSize([adding])
  if (axis === 'row') {
    const half = (width - GAP_PX) / 2
    return half >= Math.max(kept.width, added.width) && height >= added.height
  }
  const half = (height - GAP_PX) / 2
  return half >= Math.max(kept.height, added.height) && width >= added.width
}

/** The card that fills the workspace: the maximized one, else the focused one when cramped. */
export function soleCard(layout: Layout, area: Area | null): CardId | null {
  return layout.maximized ?? (isCramped(layout, area) ? layout.focused : null)
}

/**
 * Whether the window is too small for every card to keep the least room any card needs. Then
 * only the card the user is in shows, and the others wait behind a menu.
 */
export function isCramped(layout: Layout, area: Area | null): boolean {
  if (!area) return false
  const { cards } = layoutFrames(layout.tree.root, { hidden: null, maximized: null })
  if (cards.length < 2) return false
  return cards.some(
    ({ rect }) =>
      rect.w * area.width - GAP_PX < CRAMPED.width ||
      rect.h * area.height - GAP_PX < CRAMPED.height,
  )
}
