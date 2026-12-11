import {
  Cancel01Icon,
  CollapseIcon,
  ExpandIcon,
  LayoutTwoColumnIcon,
  LayoutTwoRowIcon,
  PlusSignIcon,
} from '@hugeicons/core-free-icons'

import { IconAction } from '@/components/icon'
import { useSidebarShown } from '@/features/sidebar/store'
import { cn } from '@/lib/utils'

import { CardBody } from './card-body'
import { canCloseCard } from './layout'
import { canSplitCard } from './room'
import { useLayout } from './store'
import { TabStripView } from './tab-strip-view'
import { activeTab, type CardKind, type Tab, type TabStrip, type TabId } from './tabs'
import { type CardId, cardIds } from './tree'

/** Kinds that hold a page or a terminal: only the latest few stay loaded in the background. */
const HEAVY: ReadonlySet<CardKind> = new Set(['preview', 'shell', 'devServer'])
const HEAVY_KEPT = 6

export function CardView({ card }: { card: CardId }) {
  const strip = useLayout((layout) => layout.strips[card])
  const tree = useLayout((layout) => layout.tree)
  const splitsRight = useLayout((layout) => canSplitCard(layout, card, 'row', layout.area))
  const splitsDown = useLayout((layout) => canSplitCard(layout, card, 'column', layout.area))
  const closable = useLayout((layout) => canCloseCard(layout, card))
  const maximizedCard = useLayout((layout) => layout.maximized)
  const split = useLayout((layout) => layout.split)
  const close = useLayout((layout) => layout.close)
  const toggleMaximized = useLayout((layout) => layout.toggleMaximized)
  const openTab = useLayout((layout) => layout.openTab)
  const focus = useLayout((layout) => layout.focus)
  const sidebarShown = useSidebarShown()
  if (!strip) return null

  const maximized = maximizedCard === card
  const ids = cardIds(tree.root)
  // With the sidebar hidden, the top-left card's header makes room for the lights and the
  // toggle, Search and New thread beside them.
  const firstInRow = !sidebarShown && card === (maximizedCard ?? ids[0])

  return (
    <section
      aria-label="Card"
      onPointerDownCapture={() => focus(card)}
      onFocusCapture={() => focus(card)}
      className="group/card flex size-full min-h-0 min-w-0 flex-col overflow-hidden rounded-xl bg-card"
    >
      <header
        className={cn(
          'flex h-10 flex-none items-center gap-0.5 px-1.5 drag-region',
          firstInRow && 'pl-[calc(var(--lights-width)+104px)]',
        )}
      >
        <TabStripView card={card} strip={strip} />
        <div className="flex gap-px opacity-0 transition-opacity no-drag-region group-hover/card:opacity-100 group-has-focus-visible/card:opacity-100">
          <IconAction icon={PlusSignIcon} label="New tab" onClick={() => openTab(card)} />
          {splitsRight && (
            <IconAction
              icon={LayoutTwoColumnIcon}
              label="Split right"
              onClick={() => split(card, 'row')}
            />
          )}
          {splitsDown && (
            <IconAction
              icon={LayoutTwoRowIcon}
              label="Split down"
              onClick={() => split(card, 'column')}
            />
          )}
          <IconAction
            icon={maximized ? CollapseIcon : ExpandIcon}
            label={maximized ? 'Restore' : 'Maximize'}
            onClick={() => toggleMaximized(card)}
          />
          {closable && (
            <IconAction icon={Cancel01Icon} label="Close card" onClick={() => close(card)} />
          )}
        </div>
      </header>
      <CardTabs card={card} strip={strip} />
    </section>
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
