import { type Pose, splitFrame } from './motion'
import type { Axis, CardId, LayoutNode } from './tree'

/** A box as shares of the workspace, from its top left corner. */
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface CardFrame {
  card: CardId
  rect: Rect
  shown: boolean
}

export interface GutterFrame {
  /** Child indices from the root to the split it divides. */
  path: readonly number[]
  /** It sits after child `divider` of that split. */
  divider: number
  axis: Axis
  /** The split it divides. */
  split: Rect
  /** Where it sits along the split's axis, as a share of the workspace. */
  at: number
  sizes: readonly number[]
  shown: boolean
}

export interface Frames {
  cards: CardFrame[]
  gutters: GutterFrame[]
}

const WHOLE: Rect = { x: 0, y: 0, w: 1, h: 1 }

/** Where every card and divider sits in `pose`, so cards can be drawn side by side, never nested. */
export function layoutFrames(root: LayoutNode, pose: Pose): Frames {
  const frames: Frames = { cards: [], gutters: [] }
  place(root, WHOLE, [], true, pose, frames)
  return frames
}

function place(
  node: LayoutNode,
  rect: Rect,
  path: readonly number[],
  shown: boolean,
  pose: Pose,
  frames: Frames,
): void {
  if (node.kind === 'card') {
    frames.cards.push({ card: node.id, rect, shown })
    return
  }
  const frame = splitFrame(node, pose)
  const row = node.axis === 'row'
  const length = row ? rect.w : rect.h
  let offset = row ? rect.x : rect.y
  node.children.forEach((child, index) => {
    if (index > 0) {
      frames.gutters.push({
        path,
        divider: index - 1,
        axis: node.axis,
        split: rect,
        at: offset,
        sizes: node.sizes,
        shown: shown && (frame.gaps[index - 1] ?? true),
      })
    }
    const size = (frame.grows[index] ?? 0) * length
    const childRect = row ? { ...rect, x: offset, w: size } : { ...rect, y: offset, h: size }
    place(child, childRect, [...path, index], shown && (frame.shown[index] ?? true), pose, frames)
    offset += size
  })
}
