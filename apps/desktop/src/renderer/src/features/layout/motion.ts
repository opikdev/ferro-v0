import { type CardId, cardIds, type LayoutNode } from './tree'

/** How long cards and the sidebar take to move; `duration-200` in the views must match. */
export const MOTION_MS = 200

/** What draws differently from the tree itself while cards move or one is maximized. */
export interface Pose {
  /** A card opening or closing: it draws with no share, and the card before it holds that share. */
  readonly hidden: CardId | null
  readonly maximized: CardId | null
}

/** How one split draws in a pose; CSS transitions ease between poses. */
export interface SplitFrame {
  /** Each child's flex grow. They sum to 1, so the split stays full. */
  readonly grows: number[]
  readonly shown: boolean[]
  /** Whether each divider between two children shows. */
  readonly gaps: boolean[]
}

type Split = Extract<LayoutNode, { kind: 'split' }>

export function splitFrame(node: Split, pose: Pose): SplitFrame {
  let grows = [...node.sizes]
  const shown = node.children.map(() => true)
  const gaps = node.children.slice(1).map(() => true)

  const { maximized, hidden } = pose
  if (maximized !== null && contains(node, maximized)) {
    node.children.forEach((child, index) => {
      if (contains(child, maximized)) return
      grows[index] = 0
      shown[index] = false
    })
    const total = grows.reduce((sum, grow) => sum + grow, 0)
    grows = grows.map((grow) => grow / total)
    gaps.fill(false)
  }

  const index = node.children.findIndex((child) => child.kind === 'card' && child.id === hidden)
  const neighbour = index === 0 ? 1 : index - 1
  if (index >= 0 && neighbour < grows.length) {
    grows[neighbour] = (grows[neighbour] ?? 0) + (grows[index] ?? 0)
    grows[index] = 0
    shown[index] = false
    gaps[Math.max(index - 1, 0)] = false
  }

  return { grows, shown, gaps }
}

function contains(node: LayoutNode, card: CardId): boolean {
  return cardIds(node).includes(card)
}
