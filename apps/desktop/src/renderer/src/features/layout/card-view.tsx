import type { ThreadId } from '@ferro/protocol'
import {
  Cancel01Icon,
  CollapseIcon,
  ExpandIcon,
  LayoutTwoColumnIcon,
  LayoutTwoRowIcon,
  MoreHorizontalIcon,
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
import { cn } from '@/lib/utils'

import { type CommandId, formatChord } from '../../../../shared/commands'
import { ThreadBody, ToolBody } from './card-body'
import { type Slot, THREAD_CARD, toolsAt } from './columns'
import { ToolDropTarget } from './drop-target'
import { type LayoutStore, useLayout } from './store'
import { TabStripView } from './tab-strip-view'
import { activeTab, type Tab, type TabId, type TabStrip, type ToolKind } from './tabs'
import { type CardId, cardIds } from './tree'

/** Kinds that hold a page or a terminal: only the latest few stay loaded in the background. */
const HEAVY: ReadonlySet<ToolKind> = new Set(['preview', 'shell', 'devServer'])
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

/** The column's thread, or the new-thread composer: no tabs, and it never closes. */
export function ThreadCard({ slot, thread }: { slot: Slot; thread: ThreadId | null }) {
  return (
    <CardFrame slot={slot} card={THREAD_CARD} label={thread === null ? 'New thread' : 'Thread'}>
      <ThreadBody slot={slot} thread={thread} />
    </CardFrame>
  )
}

/** A tool card: its tabs, and what the active one shows. */
export function ToolCard({ slot, card }: { slot: Slot; card: CardId }) {
  const strip = useLayout((layout) => layout.views[slot]?.strips[card])
  const folded = useLayout((layout) => layout.views[slot]?.folded)
  const thread = useLayout((layout) => layout.columns[slot]?.thread ?? null)
  const focused = useLayout(
    (layout) => layout.focused === slot && layout.columns[slot]?.card === card,
  )
  if (!strip || !folded) return null

  return (
    <CardFrame slot={slot} card={card} label="Tools">
      <header className="flex h-10 flex-none items-center gap-0.5 px-1.5">
        <TabStripView slot={slot} card={card} strip={strip} folded={folded} focused={focused} />
        <CardActions slot={slot} card={card} shown={focused} />
      </header>
      <ToolDropTarget slot={slot} card={card}>
        <CardTabs slot={slot} card={card} strip={strip} thread={thread} />
      </ToolDropTarget>
    </CardFrame>
  )
}

interface Action {
  label: string
  icon: typeof Cancel01Icon
  command: CommandId
  run: () => void
}

/**
 * Split, maximize and close. They show while the card is the one the user is in, or the pointer
 * is over it; a narrow card folds them into one menu so its tabs keep their room.
 */
function CardActions({ slot, card, shown }: { slot: Slot; card: CardId; shown: boolean }) {
  const keysOf = useKeymap()
  // Splitting moves the active tab beside, so a card needs a second tab of its own.
  const splits = useLayout((layout) => (toolsAt(layout, slot).strips[card]?.tabs.length ?? 0) > 1)
  const maximized = useLayout(
    (layout) => layout.maximized?.slot === slot && layout.maximized.card === card,
  )
  const moveTabBeside = useLayout((layout) => layout.moveTabBeside)
  const close = useLayout((layout) => layout.closeCard)
  const toggleMaximized = useLayout((layout) => layout.toggleMaximized)
  const splitBeside = (axis: 'row' | 'column') => {
    const strip = toolsAt(useLayout.getState(), slot).strips[card]
    if (strip) moveTabBeside(slot, activeTab(strip).id, card, axis)
  }

  const actions: Action[] = [
    splits && {
      label: 'Split right',
      icon: LayoutTwoColumnIcon,
      command: 'splitRight' as const,
      run: () => splitBeside('row'),
    },
    splits && {
      label: 'Split down',
      icon: LayoutTwoRowIcon,
      command: 'splitDown' as const,
      run: () => splitBeside('column'),
    },
    {
      label: maximized ? 'Restore' : 'Maximize',
      icon: maximized ? CollapseIcon : ExpandIcon,
      command: 'maximizeCard' as const,
      run: () => toggleMaximized(slot, card),
    },
    {
      label: 'Close card',
      icon: Cancel01Icon,
      command: 'closeCard' as const,
      run: () => close(slot, card),
    },
  ].filter((action) => action !== false)

  return (
    <div
      className={cn(
        'flex flex-none gap-px transition-opacity duration-120 group-hover/card:opacity-100 group-has-focus-visible/card:opacity-100 has-aria-expanded:opacity-100',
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
