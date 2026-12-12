import type { ThreadId } from '@ferro/protocol'

import { registerCommand } from '@/features/commands/registry'
import { useSettings } from '@/features/settings/store'
import { useThreads } from '@/features/threads/store'

import type { CommandId } from '../../../../shared/commands'
import { focusedColumn, type Slot, THREAD_CARD, toolCards, toolsAt } from './columns'
import { kindApplies, SHOW_COMMAND, TOOL_KINDS } from './kinds'
import type { Rect } from './rects'
import { layoutFrames } from './rects'
import { type Direction, nearest } from './spatial'
import { canSplitHere, type LayoutStore, shownTab, useLayout } from './store'
import { activeTab, type TabStrip } from './tabs'
import { type CardId, cardId } from './tree'

/** The tab keys ⌘1 to ⌘8 reach; ⌘9 is always the last tab. */
const NUMBERED: readonly CommandId[] = [
  'tab1',
  'tab2',
  'tab3',
  'tab4',
  'tab5',
  'tab6',
  'tab7',
  'tab8',
]

const DIRECTIONS: readonly Direction[] = ['left', 'right', 'up', 'down']
const FOCUS: Readonly<Record<Direction, CommandId>> = {
  left: 'focusLeft',
  right: 'focusRight',
  up: 'focusUp',
  down: 'focusDown',
}
const MOVE: Readonly<Record<Direction, CommandId>> = {
  left: 'moveTabLeft',
  right: 'moveTabRight',
  up: 'moveTabUp',
  down: 'moveTabDown',
}

/** Settings cover the cards, so card keys wait until they close. */
const onCards = () => useSettings.getState().page === null

const layout = () => useLayout.getState()
const always = () => true

function command(id: CommandId, run: () => void, enabled: () => boolean = always): () => void {
  return registerCommand(id, { run, enabled: () => onCards() && enabled() })
}

const slotOf = (index: number): Slot => (index === 1 ? 1 : 0)

/** Every card on screen as a box of the workspace, named `slot:card`. */
function boxes(state: LayoutStore): { id: string; rect: Rect }[] {
  const both = state.shown.length > 1 && state.shown.every(Boolean)
  return state.views.flatMap((view, index) => {
    if (!state.shown[index]) return []
    const x = both && index === 1 ? state.split : 0
    const w = both ? (index === 0 ? state.split : 1 - state.split) : 1
    return layoutFrames(view.root, { hidden: null, maximized: null }).cards.map((frame) => ({
      id: `${index}:${frame.card}`,
      rect: { ...frame.rect, x: x + frame.rect.x * w, w: frame.rect.w * w },
    }))
  })
}

function neighbourOf(direction: Direction): { slot: Slot; card: CardId } | undefined {
  const state = layout()
  const to = nearest(boxes(state), `${state.focused}:${focusedColumn(state).card}`, direction)
  if (to === undefined) return undefined
  const [slot, card] = to.split(':').map(Number)
  return { slot: slotOf(slot ?? 0), card: cardId(card ?? 0) }
}

/** Puts keyboard focus in `card`: its open tab, or the thread's composer. */
function enter(slot: Slot, card: CardId): void {
  layout().focus(slot, card)
  requestAnimationFrame(() => {
    const root = document.querySelector<HTMLElement>(`[data-card="${slot}:${card}"]`)
    const target =
      root?.querySelector<HTMLElement>('[role=tab][aria-selected=true]') ??
      root?.querySelector<HTMLElement>('textarea, [contenteditable=true]')
    target?.focus()
  })
}

/** The focused tool card's strip as drawn, folded tabs included. */
function focusedStrip(): { slot: Slot; card: CardId; strip: TabStrip } | undefined {
  const state = layout()
  const card = focusedColumn(state).card
  const strip = state.views[state.focused]?.strips[card]
  return card === THREAD_CARD || !strip ? undefined : { slot: state.focused, card, strip }
}

function selectAt(index: (count: number, at: number) => number): void {
  const focused = focusedStrip()
  if (!focused) return
  const { slot, card, strip } = focused
  const tab = strip.tabs[index(strip.tabs.length, strip.active)]
  if (tab) layout().selectTab(slot, card, tab.id)
}

/** The tab the user was on before the ones on screen now, in the focused column. */
function lastUsed(): void {
  const state = layout()
  const slot = state.focused
  const view = state.views[slot]
  if (!view) return
  const drawn = Object.entries(view.strips).flatMap(([card, strip]) =>
    strip ? strip.tabs.map((tab) => ({ card: cardId(Number(card)), tab })) : [],
  )
  const shown = new Set(
    Object.values(view.strips).flatMap((strip) => (strip ? [activeTab(strip).id] : [])),
  )
  const tab = state.recent.findLast(
    (each) => !shown.has(each) && drawn.some((entry) => entry.tab.id === each),
  )
  const entry = drawn.find((each) => each.tab.id === tab)
  if (entry) state.selectTab(slot, entry.card, entry.tab.id)
}

/** The thread last looked at that isn't in a column, for ⌘\. */
function lastOtherThread(): ThreadId | undefined {
  const { threads, seen } = useThreads.getState()
  const shown = new Set(layout().columns.map((column) => column.thread))
  return threads
    .filter((thread) => thread.archivedAt === null && !shown.has(thread.id))
    .toSorted((a, b) => (seen[b.id] ?? 0) - (seen[a.id] ?? 0))[0]?.id
}

function toggleBeside(): void {
  const state = layout()
  // The right column is the one beside, so pressing twice comes back to where the user was.
  if (state.columns.length > 1) {
    state.closeColumn(1)
    return
  }
  const other = lastOtherThread()
  if (other !== undefined) state.openThread(other, 'beside')
}

/** Whether `kind` can show in the focused column. */
function applies(kind: (typeof TOOL_KINDS)[number]): boolean {
  const thread = focusedColumn(layout()).thread
  const found =
    thread === null ? null : useThreads.getState().threads.find((each) => each.id === thread)
  if (thread !== null && !found) return false
  return kindApplies(kind, found ?? null, useThreads.getState().projects)
}

/** The keys that arrange columns, cards and tabs; each acts where the user is. */
export function registerLayoutCommands(): () => void {
  const stops = [
    command('newTab', () => layout().show(null)),
    command(
      'closeCard',
      () => {
        const state = layout()
        const card = focusedColumn(state).card
        if (card !== THREAD_CARD) state.closeCard(state.focused, card)
        else state.closeColumn(state.focused)
      },
      () => focusedColumn(layout()).card !== THREAD_CARD || layout().columns.length > 1,
    ),
    command(
      'closeAllTools',
      () => layout().closeAllTools(layout().focused),
      () => toolCards(toolsAt(layout(), layout().focused)).length > 0,
    ),
    command(
      'reopenTab',
      () => layout().reopenClosed(),
      () => {
        const state = layout()
        const key = focusedColumn(state).thread ?? ''
        return state.closed.some((entry) => entry.key === key)
      },
    ),
    command(
      'toggleBeside',
      toggleBeside,
      () =>
        layout().columns.length > 1 || (layout().fitsBeside() && lastOtherThread() !== undefined),
    ),
    ...TOOL_KINDS.map((kind) =>
      command(
        SHOW_COMMAND[kind],
        () => layout().show(kind),
        () => applies(kind),
      ),
    ),
    ...(['row', 'column'] as const).map((axis) =>
      command(
        axis === 'row' ? 'splitRight' : 'splitDown',
        () => {
          const state = layout()
          state.splitCard(state.focused, focusedColumn(state).card, axis)
        },
        () => {
          const state = layout()
          return canSplitHere(state, state.focused, focusedColumn(state).card, axis)
        },
      ),
    ),
    command(
      'maximizeCard',
      () => layout().toggleMaximized(layout().focused, focusedColumn(layout()).card),
      () => layout().maximized !== null || boxes(layout()).length > 1,
    ),
    command('previousTab', () => selectAt((count, at) => (at - 1 + count) % count)),
    command('nextTab', () => selectAt((count, at) => (at + 1) % count)),
    command('lastUsedTab', lastUsed),
    command('lastTab', () => selectAt((count) => count - 1)),
    ...NUMBERED.map((id, index) => command(id, () => selectAt(() => index))),
    ...DIRECTIONS.map((direction) =>
      command(
        FOCUS[direction],
        () => {
          const to = neighbourOf(direction)
          if (to) enter(to.slot, to.card)
        },
        () => neighbourOf(direction) !== undefined,
      ),
    ),
    ...DIRECTIONS.map((direction) =>
      command(MOVE[direction], () => {
        const state = layout()
        const from = focusedStrip()
        const to = neighbourOf(direction)
        // Tabs stay in their column and off the thread card.
        if (!from || !to || to.slot !== from.slot || to.card === THREAD_CARD) return
        const tab = shownTab(state, from.slot, from.card)
        if (tab !== undefined) state.moveTab(from.slot, tab, to.card, Number.POSITIVE_INFINITY)
      }),
    ),
  ]
  return () => {
    for (const stop of stops) stop()
  }
}
