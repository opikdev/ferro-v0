import {
  Cancel01Icon,
  CollapseIcon,
  DashboardSquare01Icon,
  ExpandIcon,
  LayoutTwoColumnIcon,
  LayoutTwoRowIcon,
  MoreHorizontalIcon,
} from '@hugeicons/core-free-icons'
import { useShallow } from 'zustand/react/shallow'

import { Icon, IconAction } from '@/components/icon'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useKeymap } from '@/features/commands/use-keymap'
import { useSidebarShown } from '@/features/sidebar/store'
import { useThreads } from '@/features/threads/store'
import { needsAction, useUpdates } from '@/features/updates/store'
import { cn } from '@/lib/utils'

import { type CommandId, formatChord } from '../../../../shared/commands'
import { CardBody } from './card-body'
import { DropTarget } from './drop-target'
import { canCloseCard, openThreads } from './layout'
import { canSplitCard, isCramped, soleCard } from './room'
import { useLayout } from './store'
import { TabStripView } from './tab-strip-view'
import { tabTitle } from './tab-title'
import { activeTab, type CardKind, type Tab, type TabId, type TabStrip } from './tabs'
import { type CardId, cardIds } from './tree'

/** Kinds that hold a page or a terminal: only the latest few stay loaded in the background. */
const HEAVY: ReadonlySet<CardKind> = new Set(['preview', 'shell', 'devServer'])
const HEAVY_KEPT = 6

export function CardView({ card }: { card: CardId }) {
  const strip = useLayout((layout) => layout.strips[card])
  const first = useLayout((layout) => cardIds(layout.tree.root)[0])
  // A card shown alone, maximized or in a small window, needs no ring to say it's the one.
  const many = useLayout(
    (layout) => cardIds(layout.tree.root).length > 1 && soleCard(layout, layout.area) === null,
  )
  const focused = useLayout((layout) => layout.focused === card)
  const sole = useLayout((layout) => soleCard(layout, layout.area))
  const focus = useLayout((layout) => layout.focus)
  const sidebarShown = useSidebarShown()
  const update = useUpdates((state) => needsAction(state.status))
  if (!strip) return null

  // With the sidebar hidden, the top-left card's header makes room for the lights and the
  // toggle, Search and New thread beside them.
  const firstInRow = !sidebarShown && card === (sole ?? first)

  return (
    <section
      aria-label="Card"
      data-card={card}
      onPointerDownCapture={() => focus(card)}
      onFocusCapture={() => focus(card)}
      className="group/card @container/card relative flex size-full min-h-0 min-w-0 flex-col overflow-hidden rounded-xl bg-card"
    >
      <header
        className={cn(
          'flex h-10 flex-none items-center gap-0.5 px-1.5 drag-region',
          firstInRow && 'pl-[calc(var(--lights-width)+104px)]',
          // The update's button joins the toggle, Search and New thread there.
          firstInRow && update && 'pl-[calc(var(--lights-width)+134px)]',
        )}
      >
        <TabStripView card={card} strip={strip} focused={focused || !many} />
        <CardActions card={card} shown={focused} />
      </header>
      <DropTarget card={card}>
        <CardTabs card={card} strip={strip} />
      </DropTarget>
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
function CardActions({ card, shown }: { card: CardId; shown: boolean }) {
  const keysOf = useKeymap()
  const splitsRight = useLayout((layout) => canSplitCard(layout, card, 'row', layout.area))
  const splitsDown = useLayout((layout) => canSplitCard(layout, card, 'column', layout.area))
  const closable = useLayout((layout) => canCloseCard(layout, card))
  const maximized = useLayout((layout) => layout.maximized === card)
  const cramped = useLayout((layout) => isCramped(layout, layout.area))
  const split = useLayout((layout) => layout.split)
  const close = useLayout((layout) => layout.close)
  const toggleMaximized = useLayout((layout) => layout.toggleMaximized)

  const actions: Action[] = [
    splitsRight && {
      label: 'Split right',
      icon: LayoutTwoColumnIcon,
      command: 'splitRight' as const,
      run: () => split(card, 'row'),
    },
    splitsDown && {
      label: 'Split down',
      icon: LayoutTwoRowIcon,
      command: 'splitDown' as const,
      run: () => split(card, 'column'),
    },
    !cramped &&
      (closable || maximized) && {
        label: maximized ? 'Restore' : 'Maximize',
        icon: maximized ? CollapseIcon : ExpandIcon,
        command: 'maximizeCard' as const,
        run: () => toggleMaximized(card),
      },
    closable && {
      label: 'Close card',
      icon: Cancel01Icon,
      command: 'closeCard' as const,
      run: () => close(card),
    },
  ].filter((action) => action !== false)
  if (actions.length === 0 && !cramped) return null

  return (
    <div
      className={cn(
        'flex flex-none gap-px transition-opacity duration-120 no-drag-region group-hover/card:opacity-100 group-has-focus-visible/card:opacity-100 has-aria-expanded:opacity-100',
        shown ? 'opacity-100' : 'opacity-0',
      )}
    >
      {cramped && <CardSwitcher />}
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
      {actions.length > 0 && (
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
      )}
    </div>
  )
}

/** With the window too small for them all, the other cards are a pick away. */
function CardSwitcher() {
  const cards = useLayout(useShallow((layout) => cardIds(layout.tree.root)))
  const focused = useLayout((layout) => layout.focused)
  const strips = useLayout((layout) => layout.strips)
  const anchor = useLayout((layout) => layout.anchor)
  const threads = useThreads((state) => state.threads)
  const loaded = useThreads((state) => state.loaded)
  const several = useLayout((layout) => openThreads(layout).length > 1)
  const focus = useLayout((layout) => layout.focus)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Cards: ${cards.length}`}
        className="flex h-7 items-center gap-1 rounded-md px-1.5 text-muted-foreground hover:bg-hover hover:text-foreground"
      >
        <Icon icon={DashboardSquare01Icon} />
        <span className="text-xs tabular-nums">{cards.length}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {cards.map((each) => {
          const strip = strips[each]
          const title = strip && tabTitle(activeTab(strip), { threads, anchor, loaded, several })
          return (
            <DropdownMenuItem key={each} onClick={() => focus(each)}>
              <span className="min-w-0 flex-1 truncate">{title?.label ?? 'Card'}</span>
              {strip && strip.tabs.length > 1 && (
                <span className="text-[11.5px] text-faint tabular-nums">
                  {strip.tabs.length} tabs
                </span>
              )}
              {each === focused && (
                <span className="size-1.5 flex-none rounded-full bg-foreground">
                  <span className="sr-only">Showing</span>
                </span>
              )}
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * Every tab the user has been to stays mounted behind the active one, so switching back keeps
 * its scroll, its half-typed text and its page; heavy ones beyond the latest few are let go.
 */
function CardTabs({ card, strip }: { card: CardId; strip: TabStrip }) {
  const recent = useLayout((layout) => layout.recent)
  // Joined, so the selector's answer compares equal while the kept tabs stay the same.
  const heavy = new Set(
    useLayout((layout) => heavyKept(layout.strips, layout.recent))
      .split(',')
      .map(Number),
  )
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
        <CardBody card={card} tab={tab} />
      </div>
    )
  })
}

function isHeavy(tab: Tab): boolean {
  return tab.kind !== null && HEAVY.has(tab.kind)
}

/** The heavy tabs that stay loaded: the latest few the user was on. */
function heavyKept(
  strips: Readonly<Partial<Record<CardId, TabStrip>>>,
  recent: readonly TabId[],
): string {
  const heavy = new Set(
    Object.values(strips).flatMap(
      (strip) => strip?.tabs.filter(isHeavy).map((tab) => tab.id) ?? [],
    ),
  )
  return recent
    .filter((tab) => heavy.has(tab))
    .slice(-HEAVY_KEPT)
    .join(',')
}
