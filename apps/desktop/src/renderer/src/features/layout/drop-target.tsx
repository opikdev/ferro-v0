import { type DragEvent, type ReactNode, useState } from 'react'

import { cn } from '@/lib/utils'

import { type Dragged, draggedKind, draggedOver, type Zone, zoneAt, zoneSplit } from './drag'
import { cardOfTab, stripOf } from './layout'
import { canSplitCard } from './room'
import { useLayout } from './store'
import type { CardId } from './tree'

const ZONE_LABEL: Readonly<Record<Exclude<Zone, 'center'>, string>> = {
  left: 'Split left',
  right: 'Split right',
  top: 'Split up',
  bottom: 'Split down',
}

const ZONE_BOX: Readonly<Record<Zone, string>> = {
  center: 'inset-0',
  left: 'inset-y-0 left-0 w-1/2',
  right: 'inset-y-0 right-0 w-1/2',
  top: 'inset-x-0 top-0 h-1/2',
  bottom: 'inset-x-0 bottom-0 h-1/2',
}

/** The zone a drop at the pointer would use, or none when it would change nothing. */
function zoneFor(card: CardId, dragged: Dragged, event: DragEvent<HTMLElement>): Zone | null {
  const layout = useLayout.getState()
  const from = 'tab' in dragged ? cardOfTab(layout, dragged.tab) : undefined
  const alone = from === card && (stripOf(layout, card)?.tabs.length ?? 0) < 2
  if (alone) return null
  const zone = zoneAt(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect())
  if (zone === 'center') return from === card ? null : 'center'
  const { axis } = zoneSplit(zone)
  const fits = canSplitCard(layout, card, axis, layout.area, draggedKind(dragged))
  if (fits) return zone
  return from === card ? null : 'center'
}

function drop(card: CardId, dragged: Dragged, zone: Zone): void {
  const layout = useLayout.getState()
  if (zone === 'center') {
    if ('thread' in dragged) layout.openThread(dragged.thread, { card })
    else layout.moveTab(dragged.tab, card, Number.POSITIVE_INFINITY)
    return
  }
  const { axis, side } = zoneSplit(zone)
  if ('thread' in dragged) layout.openThread(dragged.thread, { beside: card, axis, side })
  else layout.moveTabBeside(dragged.tab, card, axis, side)
}

/**
 * A card's body as a place to drop tabs and threads: the middle adds a tab, and an edge band
 * splits the card there, when there's room for one more.
 */
export function DropTarget({ card, children }: { card: CardId; children: ReactNode }) {
  const [zone, setZone] = useState<Zone | null>(null)
  const [thread, setThread] = useState(false)

  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    const dragged = draggedOver(event)
    if (!dragged) return
    const next = zoneFor(card, dragged, event)
    if (next) {
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
    }
    setZone(next)
    setThread('thread' in dragged)
  }

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    const dragged = draggedOver(event)
    setZone(null)
    if (!dragged || !zone) return
    event.preventDefault()
    drop(card, dragged, zone)
  }

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col"
      onDragOver={onDragOver}
      onDragLeave={(event) => {
        const to = event.relatedTarget
        if (!(to instanceof Node && event.currentTarget.contains(to))) setZone(null)
      }}
      onDrop={onDrop}
    >
      {children}
      {zone && (
        <div
          aria-hidden
          className={cn(
            'pointer-events-none absolute z-10 grid place-items-center rounded-lg bg-raised/85 ring-1 ring-foreground/20 transition-[inset,width,height] duration-120 ring-inset',
            ZONE_BOX[zone],
          )}
        >
          <span className="rounded-md bg-raised px-2.5 py-1 text-[12.5px] text-foreground shadow-sm">
            {zone === 'center' ? (thread ? 'Open here' : 'Move here') : ZONE_LABEL[zone]}
          </span>
        </div>
      )}
    </div>
  )
}
