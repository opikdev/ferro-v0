import { layoutFrames, type Rect } from './rects'
import type { CardId, LayoutNode } from './tree'

export type Direction = 'left' | 'right' | 'up' | 'down'

/** Shares this close count as touching. */
const EDGE = 1e-6

/** The card next to `card` in `direction` in one tree; none at its edge. */
export function neighbour(
  root: LayoutNode,
  card: CardId,
  direction: Direction,
): CardId | undefined {
  const cards = layoutFrames(root, { hidden: null, maximized: null }).cards
  return nearest(
    cards.map((each) => ({ id: each.card, rect: each.rect })),
    card,
    direction,
  )
}

/**
 * The box next to `from` in `direction`: of those beyond its edge that overlap it across, the
 * nearest, then the one whose middle lines up best. None at the edge.
 */
export function nearest<Id>(
  boxes: readonly { id: Id; rect: Rect }[],
  from: Id,
  direction: Direction,
): Id | undefined {
  const start = boxes.find((each) => each.id === from)?.rect
  if (!start) return undefined
  const across = direction === 'left' || direction === 'right' ? 'y' : 'x'
  const candidates = boxes
    .filter((each) => each.id !== from && beyond(start, each.rect, direction))
    .filter((each) => overlap(start, each.rect, across) > EDGE)
    .map((each) => ({
      id: each.id,
      gap: gap(start, each.rect, direction),
      offset: Math.abs(middle(start, across) - middle(each.rect, across)),
    }))
  candidates.sort((a, b) => a.gap - b.gap || a.offset - b.offset)
  return candidates[0]?.id
}

function beyond(from: Rect, to: Rect, direction: Direction): boolean {
  switch (direction) {
    case 'left':
      return to.x + to.w <= from.x + EDGE
    case 'right':
      return to.x >= from.x + from.w - EDGE
    case 'up':
      return to.y + to.h <= from.y + EDGE
    case 'down':
      return to.y >= from.y + from.h - EDGE
  }
}

function gap(from: Rect, to: Rect, direction: Direction): number {
  switch (direction) {
    case 'left':
      return from.x - (to.x + to.w)
    case 'right':
      return to.x - (from.x + from.w)
    case 'up':
      return from.y - (to.y + to.h)
    case 'down':
      return to.y - (from.y + from.h)
  }
}

function overlap(a: Rect, b: Rect, axis: 'x' | 'y'): number {
  const [start, size] = axis === 'x' ? (['x', 'w'] as const) : (['y', 'h'] as const)
  return Math.min(a[start] + a[size], b[start] + b[size]) - Math.max(a[start], b[start])
}

function middle(rect: Rect, axis: 'x' | 'y'): number {
  return axis === 'x' ? rect.x + rect.w / 2 : rect.y + rect.h / 2
}
