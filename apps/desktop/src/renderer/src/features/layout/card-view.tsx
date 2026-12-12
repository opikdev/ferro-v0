import type { ThreadId } from '@ferro/protocol'
import {
  Cancel01Icon,
  CollapseIcon,
  ExpandIcon,
  LayoutTwoColumnIcon,
  LayoutTwoRowIcon,
  MoreHorizontalIcon,
  PlusSignIcon,
} from '@hugeicons/core-free-icons'
import type { ReactNode } from 'react'

import { Icon, IconAction } from '@/components/icon'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useKeymap } from '@/features/commands/use-keymap'
import { BoardView } from '@/features/tasks/board-view'
import { useThread } from '@/features/threads/store'
import { ThreadHeader } from '@/features/threads/thread-header'
import { cn } from '@/lib/utils'

import { type CommandId, formatChord } from '../../../../shared/commands'
import { ThreadBody, ToolBody } from './card-body'
import { useLights } from './column-header'
import { type Slot, THREAD_CARD, toolsAt } from './columns'
import { ThreadDropTarget, ToolDropTarget, useThreadCardDrag } from './drop-target'
import { canSplitHere, type LayoutStore, useLayout } from './store'
import { TabStripView } from './tab-strip-view'
import { activeTab, type Tab, type TabId, type TabStrip, type ToolKind } from './tabs'
import { TasksAction } from './tasks-action'
import { type CardId, cardIds } from './tree'

/** Kinds that hold a page or a terminal: only the latest few stay loaded in the background. */
const HEAVY: ReadonlySet<ToolKind | null> = new Set(['preview', 'shell', 'devServer'])
const HEAVY_KEPT = 6

/** Whether more than one card is on screen, so the focused one needs a ring to say so. */
function manyCards(state: LayoutStore): boolean {
  const count = state.views.reduce(
    (sum, view, index) => sum + (state.shown[index] ? cardIds(view.root).length : 0),
    0,
  )
  return count > 1 && state.maximized === null
}

/** A card's frame: focus follows the pointer and the keyboard into it, with a ring when needed. */
export function CardFrame({
  slot,
  card,
  label,
  children,
}: {
  slot: Slot
  card: CardId
  label: string
  children: ReactNode
}) {
  const focused = useLayout(
    (layout) => layout.focused === slot && layout.columns[slot]?.card === card,
  )
  const many = useLayout(manyCards)
  const focus = useLayout((layout) => layout.focus)

  return (
    <section
      aria-label={label}
      data-card={`${slot}:${card}`}
      onPointerDownCapture={() => focus(slot, card)}
      onFocusCapture={() => focus(slot, card)}
      className="group/card @container/card relative flex size-full min-h-0 min-w-0 flex-col overflow-hidden rounded-xl bg-card"
    >
      {children}
      {many && focused && (
        // Over the content, so no tab's own background hides it.
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-foreground/14 ring-inset"
        />
      )}
    </section>
  )
}

/**
 * The column's thread, or the new-thread composer: no tabs, and it never closes. Alone in the
 * window it says whose column this is; with two columns their headers do, and it keeps its actions.
 */
export function ThreadCard({ slot, thread }: { slot: Slot; thread: ThreadId | null }) {
  const two = useLayout((layout) => layout.columns.length > 1)
  const focused = useLayout(isFocused(slot, THREAD_CARD))
  const info = useThread(thread)
  const lights = useCornerLights(slot, THREAD_CARD)
  const drag = useThreadCardDrag(slot)
  const newView = useLayout((layout) => layout.newView)
  const actions = useCardActions(slot, THREAD_CARD)
  // Floating over the thread, they show only while the pointer is on the card.
  const buttons = <CardActions slot={slot} actions={actions} shown={focused && !two} />

  return (
    <CardFrame slot={slot} card={THREAD_CARD} label={thread === null ? 'New thread' : 'Thread'}>
      {two ? (
        // The column's header says whose thread this is; the card's own actions float over it.
        <div className="absolute top-1.5 right-1.5 z-10 rounded-lg bg-card/90">{buttons}</div>
      ) : (
        <header className={cn('flex h-10 flex-none items-center gap-2 px-2 drag-region', lights)}>
          {thread === null ? (
            <>
              <span className="min-w-3 flex-1 self-stretch" />
              <span className="flex flex-none items-center no-drag-region">
                <TasksAction />
              </span>
              {buttons}
            </>
          ) : info ? (
            <ThreadHeader thread={info} after={buttons} onTitleDrag={drag} />
          ) : (
            <>
              <span className="min-w-3 flex-1 self-stretch" />
              {buttons}
            </>
          )}
        </header>
      )}
      {thread === null && newView === 'board' ? (
        <BoardView scope={null} />
      ) : (
        <ThreadDropTarget slot={slot}>
          <ThreadBody slot={slot} thread={thread} />
        </ThreadDropTarget>
      )}
    </CardFrame>
  )
}

/** A tool card: its tabs, a + for another, and what the active one shows. */
export function ToolCard({ slot, card }: { slot: Slot; card: CardId }) {
  const strip = useLayout((layout) => layout.views[slot]?.strips[card])
  const folded = useLayout((layout) => layout.views[slot]?.folded)
  const thread = useLayout((layout) => layout.columns[slot]?.thread ?? null)
  const focused = useLayout(isFocused(slot, card))
  const lights = useCornerLights(slot, card)
  const actions = useCardActions(slot, card)
  const addPickerTab = useLayout((layout) => layout.addPickerTab)
  if (!strip || !folded) return null

  return (
    <CardFrame slot={slot} card={card} label="Tools">
      <header className={cn('flex h-10 flex-none items-center gap-0.5 px-1.5 drag-region', lights)}>
        <TabStripView
          slot={slot}
          card={card}
          strip={strip}
          folded={folded}
          focused={focused}
          after={
            !strip.tabs.some((tab) => tab.kind === null) && (
              <IconAction
                icon={PlusSignIcon}
                label="New tab"
                onClick={() => addPickerTab(slot, card)}
                className="size-7 flex-none text-faint no-drag-region hover:text-foreground"
              />
            )
          }
        />
        <CardActions slot={slot} actions={actions} shown={focused} />
      </header>
      <ToolDropTarget slot={slot} card={card}>
        <CardTabs slot={slot} card={card} strip={strip} thread={thread} />
      </ToolDropTarget>
    </CardFrame>
  )
}

/**
 * Room for the window's lights, on the card at the top left of a lone column with the sidebar
 * hidden: the maximized card, or the first card drawn.
 */
function useCornerLights(slot: Slot, card: CardId) {
  const lights = useLights(slot)
  const corner = useLayout((layout) => {
    if (layout.columns.length > 1) return false
    if (layout.maximized?.slot === slot) return layout.maximized.card === card
    const root = layout.views[slot]?.root
    return (root ? cardIds(root)[0] : THREAD_CARD) === card
  })
  return corner && lights
}

function isFocused(slot: Slot, card: CardId) {
  return (layout: LayoutStore) => layout.focused === slot && layout.columns[slot]?.card === card
}

interface Action {
  label: string
  icon: typeof Cancel01Icon
  command: CommandId
  run: () => void
}

/**
 * What a card can do now: split right or down into a card to pick a tool in, maximize, close.
 * The thread card never closes; a split right needs room beside the thread.
 */
function useCardActions(slot: Slot, card: CardId): Action[] {
  const right = useLayout((layout) => canSplitHere(layout, slot, card, 'row'))
  const down = useLayout((layout) => canSplitHere(layout, slot, card, 'column'))
  const maximized = useLayout(
    (layout) => layout.maximized?.slot === slot && layout.maximized.card === card,
  )
  // The new-thread screen is one card already; there's nothing to maximize it over.
  const newScreen = useLayout((layout) => layout.columns[slot]?.thread === null)
  const splitCard = useLayout((layout) => layout.splitCard)
  const close = useLayout((layout) => layout.closeCard)
  const toggleMaximized = useLayout((layout) => layout.toggleMaximized)

  return [
    right && {
      label: 'Split right',
      icon: LayoutTwoColumnIcon,
      command: 'splitRight' as const,
      run: () => splitCard(slot, card, 'row'),
    },
    down && {
      label: 'Split down',
      icon: LayoutTwoRowIcon,
      command: 'splitDown' as const,
      run: () => splitCard(slot, card, 'column'),
    },
    (!newScreen || maximized) && {
      label: maximized ? 'Restore' : 'Maximize',
      icon: maximized ? CollapseIcon : ExpandIcon,
      command: 'maximizeCard' as const,
      run: () => toggleMaximized(slot, card),
    },
    card !== THREAD_CARD && {
      label: 'Close card',
      icon: Cancel01Icon,
      command: 'closeCard' as const,
      run: () => close(slot, card),
    },
  ].filter((action) => action !== false)
}

/**
 * The card's actions. They show while the card is the one the user is in, or the pointer is over
 * it; a narrow card folds them into one menu so its tabs keep their room.
 */
function CardActions({
  slot,
  actions,
  shown,
}: {
  slot: Slot
  actions: readonly Action[]
  shown: boolean
}) {
  const keysOf = useKeymap()
  const focusSlot = useLayout((layout) => layout.focusSlot)
  if (actions.length === 0) return null

  return (
    <div
      onPointerDownCapture={() => focusSlot(slot)}
      className={cn(
        'flex flex-none gap-px transition-opacity duration-120 no-drag-region group-hover/card:opacity-100 group-has-focus-visible/card:opacity-100 has-aria-expanded:opacity-100',
        shown ? 'opacity-100' : 'opacity-0',
      )}
    >
      <div className="hidden gap-px @min-[360px]/card:flex">
        {actions.map((action) => (
          <IconAction
            key={action.command}
            icon={action.icon}
            label={action.label}
            command={action.command}
            onClick={action.run}
          />
        ))}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label="Card actions"
          className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground @min-[360px]/card:hidden"
        >
          <Icon icon={MoreHorizontalIcon} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {actions.map((action) => {
            const [keys] = keysOf(action.command)
            return (
              <DropdownMenuItem key={action.command} onClick={action.run}>
                <Icon icon={action.icon} />
                {action.label}
                {keys && <DropdownMenuShortcut>{formatChord(keys)}</DropdownMenuShortcut>}
              </DropdownMenuItem>
            )
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/**
 * Every tab the user has been to stays mounted behind the active one, so switching back keeps
 * its scroll, its half-typed text and its page; heavy ones beyond the latest few are let go.
 */
export function CardTabs({
  slot,
  card,
  strip,
  thread,
}: {
  slot: Slot
  card: CardId
  strip: TabStrip
  thread: ThreadId | null
}) {
  const recent = useLayout((layout) => layout.recent)
  // Joined, so the selector's answer compares equal while the kept tabs stay the same.
  const heavy = new Set(useLayout(heavyKept).split(',').map(Number))
  const active = activeTab(strip).id

  return strip.tabs.map((tab) => {
    const shown = tab.id === active
    const kept = shown || (recent.includes(tab.id) && (!isHeavy(tab) || heavy.has(tab.id)))
    if (!kept) return null
    return (
      <div
        key={tab.id}
        inert={!shown}
        className={cn('min-h-0 flex-1 flex-col', shown ? 'flex' : 'hidden')}
      >
        <ToolBody slot={slot} card={card} tab={tab} thread={thread} />
      </div>
    )
  })
}

function isHeavy(tab: Tab): boolean {
  return HEAVY.has(tab.kind)
}

/** The heavy tabs that stay loaded: the latest few the user was on. */
function heavyKept(state: LayoutStore): string {
  const heavy = new Set<TabId>()
  state.columns.forEach((_, index) => {
    const tools = toolsAt(state, index === 1 ? 1 : 0)
    for (const strip of Object.values(tools.strips))
      for (const tab of strip?.tabs ?? []) if (isHeavy(tab)) heavy.add(tab.id)
  })
  return state.recent
    .filter((tab) => heavy.has(tab))
    .slice(-HEAVY_KEPT)
    .join(',')
}
