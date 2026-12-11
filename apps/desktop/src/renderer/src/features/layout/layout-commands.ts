import { registerCommand } from '@/features/commands/registry'
import { useSettings } from '@/features/settings/store'

import type { CommandId } from '../../../../shared/commands'
import { canCloseCard, focusedTab, stripOf } from './layout'
import { type Direction, neighbour } from './spatial'
import { useLayout } from './store'
import { activeTab } from './tabs'
import { cardIds, type CardId } from './tree'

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

/** Puts keyboard focus on `card`'s open tab, so the keys that follow go there. */
function enter(card: CardId): void {
  useLayout.getState().focus(card)
  requestAnimationFrame(() =>
    document
      .querySelector<HTMLElement>(`[data-card="${card}"] [role=tab][aria-selected=true]`)
      ?.focus(),
  )
}

function selectAt(index: (count: number, at: number) => number): void {
  const { focused, selectTab } = useLayout.getState()
  const strip = stripOf(useLayout.getState(), focused)
  if (!strip) return
  const tab = strip.tabs[index(strip.tabs.length, strip.active)]
  if (tab) selectTab(focused, tab.id)
}

/** The tab the user was on before the ones on screen now. */
function lastUsed(): void {
  const state = layout()
  const shown = new Set(
    cardIds(state.tree.root).flatMap((card) => {
      const strip = stripOf(state, card)
      return strip ? [activeTab(strip).id] : []
    }),
  )
  const tab = state.recent.findLast((each) => !shown.has(each))
  const card = cardIds(state.tree.root).find((each) =>
    stripOf(state, each)?.tabs.some((candidate) => candidate.id === tab),
  )
  if (tab !== undefined && card !== undefined) state.selectTab(card, tab)
}

/** The keys that arrange cards and tabs; each acts on the card the user is in. */
export function registerLayoutCommands(): () => void {
  const stops = [
    command('newTab', () => layout().openTab(layout().focused)),
    command(
      'closeCard',
      () => layout().close(layout().focused),
      () => canCloseCard(layout(), layout().focused),
    ),
    command(
      'reopenTab',
      () => layout().reopenClosed(),
      () => layout().closed.length > 0,
    ),
    command('splitRight', () => layout().split(layout().focused, 'row')),
    command('splitDown', () => layout().split(layout().focused, 'column')),
    command(
      'maximizeCard',
      () => layout().toggleMaximized(layout().focused),
      () => layout().maximized !== null || cardIds(layout().tree.root).length > 1,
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
          const to = neighbour(layout().tree.root, layout().focused, direction)
          if (to !== undefined) enter(to)
        },
        () => neighbour(layout().tree.root, layout().focused, direction) !== undefined,
      ),
    ),
    ...DIRECTIONS.map((direction) =>
      command(MOVE[direction], () => {
        const tab = focusedTab(layout())
        const to = neighbour(layout().tree.root, layout().focused, direction)
        if (tab && to !== undefined) layout().moveTab(tab.id, to, Number.POSITIVE_INFINITY)
      }),
    ),
  ]
  return () => {
    for (const stop of stops) stop()
  }
}
