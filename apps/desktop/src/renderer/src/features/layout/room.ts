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

/** A thread needs room to read; the other kinds get by with less. */
const THREAD_MIN: Size = { width: 320, height: 200 }
const OTHER_MIN: Size = { width: 240, height: 160 }

export function minSize(kinds: readonly (CardKind | null)[]): Size {
  return kinds.includes('thread') ? THREAD_MIN : OTHER_MIN
}

/** The smallest a card may be dragged to along `axis`. */
export function minLength(axis: Axis): number {
  return axis === 'row' ? OTHER_MIN.width : OTHER_MIN.height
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
