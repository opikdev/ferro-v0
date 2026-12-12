export type CardId = number & { readonly brand: 'CardId' }
export type Axis = 'row' | 'column'
/** Where a new card goes beside the one it splits: right or below, else left or above. */
export type Side = 'after' | 'before'

export type LayoutNode =
  | { kind: 'card'; id: CardId }
  /** `sizes` holds each child's share of the split, in order; the shares sum to 1. */
  | { kind: 'split'; axis: Axis; children: readonly LayoutNode[]; sizes: readonly number[] }

/** How cards split the space; there is always at least one card. */
export interface CardTree {
  readonly root: LayoutNode
  readonly nextId: number
}

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the one place a number becomes a CardId
export const cardId = (id: number) => id as CardId

const card = (id: CardId): LayoutNode => ({ kind: 'card', id })

export function createTree(): CardTree {
  return { root: card(cardId(0)), nextId: 1 }
}

/** Every open card, in layout order. */
export function cardIds(node: LayoutNode): CardId[] {
  return node.kind === 'card' ? [node.id] : node.children.flatMap(cardIds)
}

/** Whether `target` is open; room on screen is the layout's call. */
export function canSplit(tree: CardTree, target: CardId): boolean {
  return cardIds(tree.root).includes(target)
}

/** Opens a new card beside `target`: on the `row` or `column` axis, after it unless `side` says. */
export function splitCard(
  tree: CardTree,
  target: CardId,
  axis: Axis,
  side: Side = 'after',
): { tree: CardTree; card: CardId } | undefined {
  if (!canSplit(tree, target)) return undefined
  const added = cardId(tree.nextId)
  return {
    tree: { root: split(tree.root, target, axis, added, side), nextId: tree.nextId + 1 },
    card: added,
  }
}

/**
 * The root row's first unit, the left-most card with any cards stacked under it, and the units
 * after it. A root that isn't a row is all one unit.
 */
export function rootUnits(root: LayoutNode): { first: LayoutNode; rest: readonly LayoutNode[] } {
  const [first, ...rest] = root.kind === 'split' && root.axis === 'row' ? root.children : [root]
  return { first: first ?? root, rest }
}

/** Opens a new card in the root's row right after its first unit, taking half that unit's share. */
export function insertAfterFirst(tree: CardTree): { tree: CardTree; card: CardId } {
  const added = cardId(tree.nextId)
  const { root } = tree
  const half = root.kind === 'split' && root.axis === 'row' ? (root.sizes[0] ?? 0) / 2 : 0.5
  const next: LayoutNode =
    root.kind === 'split' && root.axis === 'row'
      ? {
          ...root,
          children: root.children.toSpliced(1, 0, card(added)),
          sizes: root.sizes.toSpliced(0, 1, half, half),
        }
      : { kind: 'split', axis: 'row', children: [root, card(added)], sizes: [half, half] }
  return { tree: { root: next, nextId: tree.nextId + 1 }, card: added }
}

/**
 * Opens a new card at the end of the root's row, taking an even share: each card keeps its
 * proportion of the rest.
 */
export function appendCard(tree: CardTree): { tree: CardTree; card: CardId } {
  const added = cardId(tree.nextId)
  const { root } = tree
  const next: LayoutNode =
    root.kind === 'split' && root.axis === 'row'
      ? {
          ...root,
          children: [...root.children, card(added)],
          sizes: [
            ...root.sizes.map((size) => (size * root.children.length) / (root.children.length + 1)),
            1 / (root.children.length + 1),
          ],
        }
      : { kind: 'split', axis: 'row', children: [root, card(added)], sizes: [0.5, 0.5] }
  return { tree: { root: next, nextId: tree.nextId + 1 }, card: added }
}

/** Closes `target`, unless it is the last card or isn't open. */
export function closeCard(tree: CardTree, target: CardId): CardTree | undefined {
  const ids = cardIds(tree.root)
  if (ids.length <= 1 || !ids.includes(target)) return undefined
  return { ...tree, root: close(tree.root, target) }
}

/** Swaps where two open cards sit; each takes the other's place and size. */
export function swapCards(tree: CardTree, a: CardId, b: CardId): CardTree {
  const ids = cardIds(tree.root)
  if (a === b || !ids.includes(a) || !ids.includes(b)) return tree
  return { ...tree, root: swap(tree.root, a, b) }
}

/**
 * Moves the divider after child `divider` of the split at `path` (child indices from the root) to
 * `boundary`, a share of the split measured from its start. Both cards beside it keep at least `min`.
 */
export function moveDivider(
  tree: CardTree,
  path: readonly number[],
  divider: number,
  boundary: number,
  min: number,
): CardTree {
  return updateSizes(tree, path, divider, (sizes) => {
    const before = sizes.slice(0, divider).reduce((sum, size) => sum + size, 0)
    const pair = pairAt(sizes, divider)
    if (pair < 2 * min) return sizes
    const first = Math.min(Math.max(boundary - before, min), pair - min)
    return sizes.with(divider, first).with(divider + 1, pair - first)
  })
}

/** Gives the two cards beside the divider equal halves of their space, as a fresh split does. */
export function evenDivider(tree: CardTree, path: readonly number[], divider: number): CardTree {
  return updateSizes(tree, path, divider, (sizes) => {
    const half = pairAt(sizes, divider) / 2
    return sizes.with(divider, half).with(divider + 1, half)
  })
}

function pairAt(sizes: readonly number[], divider: number): number {
  return (sizes[divider] ?? 0) + (sizes[divider + 1] ?? 0)
}

function updateSizes(
  tree: CardTree,
  path: readonly number[],
  divider: number,
  change: (sizes: readonly number[]) => readonly number[],
): CardTree {
  const root = updateAt(tree.root, path, (node) => {
    if (node.kind !== 'split' || divider + 1 >= node.sizes.length) return node
    return { ...node, sizes: change(node.sizes) }
  })
  return root === tree.root ? tree : { ...tree, root }
}

function updateAt(
  node: LayoutNode,
  path: readonly number[],
  change: (node: LayoutNode) => LayoutNode,
): LayoutNode {
  const [first, ...rest] = path
  if (first === undefined) return change(node)
  if (node.kind !== 'split') return node
  const child = node.children[first]
  if (!child) return node
  const updated = updateAt(child, rest, change)
  return updated === child ? node : { ...node, children: node.children.with(first, updated) }
}

function isCard(node: LayoutNode, id: CardId): boolean {
  return node.kind === 'card' && node.id === id
}

function split(
  node: LayoutNode,
  target: CardId,
  axis: Axis,
  added: CardId,
  side: Side,
): LayoutNode {
  if (node.kind === 'card') {
    if (node.id !== target) return node
    const children = side === 'after' ? [node, card(added)] : [card(added), node]
    return { kind: 'split', axis, children, sizes: [0.5, 0.5] }
  }
  const index = node.children.findIndex((child) => isCard(child, target))
  if (node.axis === axis && index >= 0) {
    // The new card takes half of the target's share.
    const half = (node.sizes[index] ?? 0) / 2
    return {
      ...node,
      children: node.children.toSpliced(side === 'after' ? index + 1 : index, 0, card(added)),
      sizes: node.sizes.toSpliced(index, 1, half, half),
    }
  }
  return {
    ...node,
    children: node.children.map((child) => split(child, target, axis, added, side)),
  }
}

function close(node: LayoutNode, target: CardId): LayoutNode {
  if (node.kind === 'card') return node
  const index = node.children.findIndex((child) => isCard(child, target))
  if (index < 0) {
    return { ...node, children: node.children.map((child) => close(child, target)) }
  }
  // The closed card's share goes to the card before it, or after it when first.
  const share = node.sizes[index] ?? 0
  const children = node.children.toSpliced(index, 1)
  const sizes = node.sizes.toSpliced(index, 1)
  const heir = Math.max(index - 1, 0)
  if (children.length === 1 && children[0]) return children[0]
  return { ...node, children, sizes: sizes.with(heir, (sizes[heir] ?? 0) + share) }
}

function swap(node: LayoutNode, a: CardId, b: CardId): LayoutNode {
  if (node.kind === 'card') {
    if (node.id === a) return card(b)
    if (node.id === b) return card(a)
    return node
  }
  return { ...node, children: node.children.map((child) => swap(child, a, b)) }
}
