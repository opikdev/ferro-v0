import type { ThreadId } from '@ferro/protocol'
import type { DragEvent } from 'react'

import type { CardKind, TabId } from './tabs'
import type { Axis, Side } from './tree'

/** What is being dragged onto cards: one of their tabs, or a thread from the sidebar. */
export type Dragged = { tab: TabId; kind: CardKind | null } | { thread: ThreadId }

/** Where on a card a drop lands: in its tabs, or in a new card on one side. */
export type Zone = 'center' | 'left' | 'right' | 'top' | 'bottom'

const DRAG_TYPE = 'application/x-ferro-card'
/** The edge bands that split: a share of the card, held between two sizes. */
const EDGE_SHARE = 0.2
const EDGE_MIN_PX = 48
const EDGE_MAX_PX = 160

// A drag's data can't be read until the drop, but the overlay needs it on the way.
let current: Dragged | null = null

export function startDrag(event: DragEvent, dragged: Dragged): void {
  current = dragged
  event.dataTransfer.setData(DRAG_TYPE, '')
  event.dataTransfer.effectAllowed = 'move'
  // Pages and terminals would swallow the drag, so they stop taking the pointer while it lasts.
  document.documentElement.dataset.dragging = ''
  const end = () => {
    current = null
    delete document.documentElement.dataset.dragging
  }
  event.currentTarget.addEventListener('dragend', end, { once: true })
}

/** What this drag carries, if it's one of ours. */
export function draggedOver(event: DragEvent): Dragged | null {
  return event.dataTransfer.types.includes(DRAG_TYPE) ? current : null
}

export function draggedKind(dragged: Dragged): CardKind | null {
  return 'thread' in dragged ? 'thread' : dragged.kind
}

function band(size: number): number {
  return Math.min(EDGE_MAX_PX, Math.max(EDGE_MIN_PX, size * EDGE_SHARE))
}

export type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom' | 'width' | 'height'>

/** The zone under the pointer, `rect` being the card's body. */
export function zoneAt(x: number, y: number, rect: Box): Zone {
  const across = band(rect.width)
  const down = band(rect.height)
  const fromLeft = x - rect.left
  const fromRight = rect.right - x
  const fromTop = y - rect.top
  const fromBottom = rect.bottom - y
  const edges: [Zone, number, number][] = [
    ['left', fromLeft, across],
    ['right', fromRight, across],
    ['top', fromTop, down],
    ['bottom', fromBottom, down],
  ]
  const near = edges.filter(([, distance, size]) => distance < size)
  near.sort((a, b) => a[1] / a[2] - b[1] / b[2])
  return near[0]?.[0] ?? 'center'
}

export function zoneSplit(zone: Exclude<Zone, 'center'>): { axis: Axis; side: Side } {
  return {
    axis: zone === 'left' || zone === 'right' ? 'row' : 'column',
    side: zone === 'left' || zone === 'top' ? 'before' : 'after',
  }
}
