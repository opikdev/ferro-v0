import { type Layout, type Slot, THREAD_CARD, type Tools, toolCards } from './columns'
import { activeTab, type CardKind, type TabId, type TabStrip, type ToolKind } from './tabs'
import { type Axis, type CardId, cardIds, type LayoutNode, rootUnits } from './tree'

/** The workspace's size in pixels. */
export interface Area {
  width: number
  height: number
}

/** The space between two cards, which a divider sits in. */
export const GAP_PX = 6

/** The least width each kind stays readable in: a thread's text and composer, a diff, a shell's lines. */
const READABLE_WIDTH: Readonly<Record<CardKind, number>> = {
  thread: 420,
  changes: 400,
  shell: 360,
  devServer: 360,
  preview: 360,
  files: 320,
  board: 320,
}

/** The least any card may be dragged down to. */
const FLOOR: Readonly<Record<Axis, number>> = { row: 280, column: 160 }

/** The width a tab needs to read well; one still picking its tool needs only a card's least. */
function readable(kind: ToolKind | null): number {
  return kind === null ? FLOOR.row : READABLE_WIDTH[kind]
}

/** The smallest a card may be dragged to along `axis`. */
export function minLength(axis: Axis): number {
  return FLOOR[axis]
}

/** The least width for two columns: two thread cards side by side. */
export const TWO_COLUMNS_PX = 2 * READABLE_WIDTH.thread + GAP_PX

/** The least width a column may be dragged down to. */
export const COLUMN_MIN_PX = READABLE_WIDTH.thread

/** Whether two columns fit side by side; before the workspace is measured, they do. */
export function fitsTwoColumns(area: Area | null): boolean {
  return area === null || area.width >= TWO_COLUMNS_PX
}

/** What a column draws: the cards that fit, and the rest folded onto them or into a sheet. */
export interface ColumnView {
  /** The tree as drawn: folded cards left out, shares stretched so each card stays readable. */
  readonly root: LayoutNode
  /** Each drawn tool card's tabs, with folded ones after the host card's own. */
  readonly strips: Readonly<Partial<Record<CardId, TabStrip>>>
  /** Tabs drawn on a card that isn't theirs. */
  readonly folded: ReadonlySet<TabId>
  /** With no room for a tool card beside the thread: every tool tab, shown in a sheet. */
  readonly sheet: TabStrip | null
}

const NONE: ReadonlySet<TabId> = new Set()

function cardMin(tools: Tools, card: CardId): number {
  if (card === THREAD_CARD) return READABLE_WIDTH.thread
  const tabs = tools.strips[card]?.tabs ?? []
  return tabs.reduce((most, tab) => Math.max(most, readable(tab.kind)), FLOOR.row)
}

/** The least width `node` needs: side by side its cards add up, stacked the widest counts. */
function nodeMin(tools: Tools, node: LayoutNode): number {
  if (node.kind === 'card') return cardMin(tools, node.id)
  const mins = node.children.map((child) => nodeMin(tools, child))
  return node.axis === 'row'
    ? mins.reduce((sum, min) => sum + min, 0) + GAP_PX * (mins.length - 1)
    : Math.max(...mins)
}

/**
 * Stretches `sizes` so each child gets at least its `mins` of `width` pixels, taking the room
 * from the others in proportion. When even the minimums don't fit, the shares stay.
 */
export function fitShares(
  sizes: readonly number[],
  mins: readonly number[],
  width: number,
): number[] {
  const free = width - GAP_PX * (sizes.length - 1)
  const least = mins.map((min) => min / free)
  if (free <= 0 || least.reduce((sum, share) => sum + share, 0) > 1) return [...sizes]
  const fixed = sizes.map(() => false)
  let result = [...sizes]
  for (;;) {
    const short = result.findIndex(
      (size, index) => !fixed[index] && size < (least[index] ?? 0) - 1e-9,
    )
    if (short < 0) return result
    fixed[short] = true
    const held = least.reduce((sum, share, index) => sum + (fixed[index] ? share : 0), 0)
    const loose = sizes.reduce((sum, size, index) => sum + (fixed[index] ? 0 : size), 0)
    result = sizes.map((size, index) => {
      if (fixed[index]) return least[index] ?? 0
      return loose > 0 ? (size / loose) * (1 - held) : 0
    })
  }
}

/** How many tool units after the thread's fit in `width` pixels. */
function unitsThatFit(
  tools: Tools,
  thread: LayoutNode,
  units: readonly LayoutNode[],
  width: number,
): number {
  let used = nodeMin(tools, thread)
  let fit = 0
  for (const unit of units) {
    used += GAP_PX + nodeMin(tools, unit)
    if (used > width) break
    fit++
  }
  return fit
}

/** Whether a new card of `kind` at the right of the column fits beside the cards there. */
export function fitsNewCard(tools: Tools, kind: ToolKind | null, width: number | null): boolean {
  if (width === null) return true
  const { first, rest } = rootUnits(tools.tree.root)
  const used = rest.reduce((sum, unit) => sum + GAP_PX + nodeMin(tools, unit), 0)
  return nodeMin(tools, first) + used + GAP_PX + readable(kind) <= width
}

/**
 * What the column at `width` pixels draws of `tools`. Tool cards fit left to right after the
 * thread's readable width; those that don't fold their tabs onto the last card that fits, and
 * with none fitting the tools wait in a sheet. `picked` is a folded tab the user chose, which
 * its host card or the sheet shows. With no width measured yet, everything shows.
 */
export function columnView(
  tools: Tools,
  width: number | null,
  picked: TabId | null = null,
  focused: CardId = THREAD_CARD,
): ColumnView {
  const { root } = tools.tree
  const whole = { root, strips: tools.strips, folded: NONE, sheet: null }
  const { first: thread, rest: units } = rootUnits(root)
  if (root.kind === 'card' || units.length === 0 || width === null) return whole
  const fit = unitsThatFit(tools, thread, units, width)

  if (fit === 0) {
    // Cards stacked under the thread stay; the units beside it wait in the sheet.
    const under = cardIds(thread)
    const strips = Object.fromEntries(
      under.flatMap((card) => {
        const strip = tools.strips[card]
        return strip ? [[card, strip]] : []
      }),
    )
    const cards = toolCards(tools).filter((card) => !under.includes(card))
    const [first, ...rest] = cards.flatMap((card) => tools.strips[card]?.tabs ?? [])
    if (!first) return { root: thread, strips, folded: NONE, sheet: null }
    const tabs: TabStrip['tabs'] = [first, ...rest]
    const shown = tools.strips[focused] ?? tools.strips[cards[0] ?? THREAD_CARD]
    const preferred = picked ?? (shown && activeTab(shown).id)
    const active = Math.max(
      tabs.findIndex((tab) => tab.id === preferred),
      0,
    )
    return { root: thread, strips, folded: NONE, sheet: { tabs, active } }
  }

  const visible = units.slice(0, fit)
  const kept = root.sizes.slice(0, fit + 1)
  const sum = kept.reduce((total, size) => total + size, 0)
  const sizes = fitShares(
    kept.map((size) => size / sum),
    [thread, ...visible].map((node) => nodeMin(tools, node)),
    width,
  )
  const drawn: LayoutNode = { ...root, children: [thread, ...visible], sizes }
  const away = units
    .slice(fit)
    .flatMap(cardIds)
    .flatMap((card) => tools.strips[card]?.tabs ?? [])
  const host = cardIds(visible.at(-1) ?? thread).at(-1)
  const own = host === undefined ? undefined : tools.strips[host]
  if (away.length === 0 || host === undefined || !own) return { ...whole, root: drawn }

  const tabs: TabStrip['tabs'] = [own.tabs[0], ...own.tabs.slice(1), ...away]
  const at = picked === null ? -1 : tabs.findIndex((tab) => tab.id === picked)
  return {
    root: drawn,
    strips: { ...tools.strips, [host]: { tabs, active: at >= 0 ? at : own.active } },
    folded: new Set(away.map((tab) => tab.id)),
    sheet: null,
  }
}

/**
 * Each column's width in pixels as it lays out, and whether it shows. Two columns share the
 * workspace; with no room for two, each lays out at the full width and only the focused one
 * shows; a maximized card's column alone shows. Unmeasured, the widths are `null`.
 */
export function columnWidths(
  layout: Layout,
  area: Area | null,
): { widths: (number | null)[]; shown: boolean[] } {
  const { columns, maximized, focused, split } = layout
  const only = (slot: Slot) => columns.map((_, index) => index === slot)
  const shown = maximized
    ? only(maximized.slot)
    : columns.length === 1 || fitsTwoColumns(area)
      ? columns.map(() => true)
      : only(focused)
  if (!area) return { widths: columns.map(() => null), shown }
  if (columns.length === 1 || !fitsTwoColumns(area))
    return { widths: columns.map(() => area.width), shown }
  const free = area.width - GAP_PX
  return { widths: [split * free, (1 - split) * free], shown }
}
