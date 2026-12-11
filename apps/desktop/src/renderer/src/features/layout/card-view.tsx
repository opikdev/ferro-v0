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
import { useLayout } from './store'
import { TabStripView } from './tab-strip-view'
import { activeTab } from './tabs'
import { type CardId, canSplit, cardIds } from './tree'

export function CardView({ card }: { card: CardId }) {
  const strip = useLayout((layout) => layout.strips[card])
  const tree = useLayout((layout) => layout.tree)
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
      className="group/card flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl bg-card"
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
          {canSplit(tree, card, 'row') && (
            <IconAction
              icon={LayoutTwoColumnIcon}
              label="Split right"
              onClick={() => split(card, 'row')}
            />
          )}
          {canSplit(tree, card, 'column') && (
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
      <CardBody card={card} tab={activeTab(strip)} />
    </section>
  )
}
