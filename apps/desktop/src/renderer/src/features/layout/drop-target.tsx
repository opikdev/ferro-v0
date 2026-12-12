import { type DragEvent, type ReactNode, useState } from 'react'

import { cn } from '@/lib/utils'

import { cardOfTab, type Slot, THREAD_CARD, toolsAt, toolsKey } from './columns'
import { type Dragged, draggedOver, inRightBand, type Zone, zoneAt, zoneSplit } from './drag'
import { fitsNewCard, GAP_PX, minLength } from './room'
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

function Overlay({ box, label }: { box: string; label: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        'pointer-events-none absolute z-10 grid place-items-center rounded-lg bg-raised/85 ring-1 ring-foreground/20 transition-[inset,width,height] duration-120 ring-inset',
        box,
      )}
    >
      <span className="rounded-md bg-raised px-2.5 py-1 text-[12.5px] text-foreground shadow-sm">
        {label}
      </span>
    </div>
  )
}

/** The zone a tab drop at the pointer would use, or none: tabs stay in their own column. */
function zoneFor(
  slot: Slot,
  card: CardId,
  dragged: Dragged,
  event: DragEvent<HTMLElement>,
): Zone | null {
  if (!('tab' in dragged)) return null
  const layout = useLayout.getState()
  if (dragged.column !== toolsKey(layout.columns[slot]?.thread ?? null)) return null
  const tools = toolsAt(layout, slot)
  const from = cardOfTab(tools, dragged.tab)
  if (from === card && (tools.strips[card]?.tabs.length ?? 0) < 2) return null
  const rect = event.currentTarget.getBoundingClientRect()
  const zone = zoneAt(event.clientX, event.clientY, rect)
  if (zone === 'center') return from === card ? null : 'center'
  const { axis } = zoneSplit(zone)
  const length = axis === 'row' ? rect.width : rect.height
  if (length >= 2 * minLength(axis) + GAP_PX) return zone
  return from === card ? null : 'center'
}

/**
 * A tool card's body as a place to drop its column's tabs: the middle adds a tab, and an edge
 * band splits the card there, when there's room for both.
 */
export function ToolDropTarget({
  slot,
  card,
  children,
}: {
  slot: Slot
  card: CardId
  children: ReactNode
}) {
  const [zone, setZone] = useState<Zone | null>(null)

  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    const dragged = draggedOver(event)
    if (!dragged || !('tab' in dragged)) return
    const next = zoneFor(slot, card, dragged, event)
    if (next) {
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
    }
    setZone(next)
  }

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    const dragged = draggedOver(event)
    setZone(null)
    if (!dragged || !('tab' in dragged) || !zone) return
    event.preventDefault()
    const layout = useLayout.getState()
    if (zone === 'center') layout.moveTab(slot, dragged.tab, card, Number.POSITIVE_INFINITY)
    else {
      const { axis, side } = zoneSplit(zone)
      layout.moveTabBeside(slot, dragged.tab, card, axis, side)
    }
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
        <Overlay box={ZONE_BOX[zone]} label={zone === 'center' ? 'Move here' : ZONE_LABEL[zone]} />
      )}
    </div>
  )
}

/** Where on the thread card a tab drop opens a card: right of it, or under it, given room. */
function threadZoneFor(slot: Slot, dragged: Dragged, event: DragEvent<HTMLElement>): Zone | null {
  if (!('tab' in dragged)) return null
  const layout = useLayout.getState()
  if (dragged.column !== toolsKey(layout.columns[slot]?.thread ?? null)) return null
  const rect = event.currentTarget.getBoundingClientRect()
  const zone = zoneAt(event.clientX, event.clientY, rect)
  if (zone === 'bottom') return rect.height >= 2 * minLength('column') + GAP_PX ? zone : null
  if (zone !== 'right') return null
  const tools = toolsAt(layout, slot)
  const from = cardOfTab(tools, dragged.tab)
  const kind =
    from === undefined ? null : tools.strips[from]?.tabs.find((tab) => tab.id === dragged.tab)
  return fitsNewCard(tools, kind?.kind ?? null, layout.widths[slot] ?? null) ? zone : null
}

/** The thread card as a place to drop its column's tabs: its right or bottom edge opens a card. */
export function ThreadDropTarget({ slot, children }: { slot: Slot; children: ReactNode }) {
  const [zone, setZone] = useState<Zone | null>(null)

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col"
      onDragOver={(event) => {
        const dragged = draggedOver(event)
        if (!dragged || !('tab' in dragged)) return
        const next = threadZoneFor(slot, dragged, event)
        if (next) {
          event.preventDefault()
          event.dataTransfer.dropEffect = 'move'
        }
        setZone(next)
      }}
      onDragLeave={(event) => {
        const to = event.relatedTarget
        if (!(to instanceof Node && event.currentTarget.contains(to))) setZone(null)
      }}
      onDrop={(event) => {
        const dragged = draggedOver(event)
        setZone(null)
        if (!dragged || !('tab' in dragged) || !zone || zone === 'center') return
        event.preventDefault()
        const { axis, side } = zoneSplit(zone)
        useLayout.getState().moveTabBeside(slot, dragged.tab, THREAD_CARD, axis, side)
      }}
    >
      {children}
      {zone && zone !== 'center' && <Overlay box={ZONE_BOX[zone]} label={ZONE_LABEL[zone]} />}
    </div>
  )
}

type ThreadZone = 'here' | 'beside'

/**
 * A column as a place to drop a sidebar thread: it replaces the column's thread, or with one
 * column and room for two, the right edge band opens it beside.
 */
export function ColumnDropTarget({ slot, children }: { slot: Slot; children: ReactNode }) {
  const [zone, setZone] = useState<ThreadZone | null>(null)

  const zoneOf = (event: DragEvent<HTMLDivElement>): ThreadZone | null => {
    const dragged = draggedOver(event)
    if (!dragged || !('thread' in dragged)) return null
    const layout = useLayout.getState()
    if (layout.columns[slot]?.thread === dragged.thread) return null
    const besideRoom = layout.columns.length === 1 && layout.fitsBeside()
    const rect = event.currentTarget.getBoundingClientRect()
    return besideRoom && inRightBand(event.clientX, rect) ? 'beside' : 'here'
  }

  return (
    <div
      className="relative flex min-h-0 min-w-0 flex-1 flex-col"
      onDragOver={(event) => {
        const dragged = draggedOver(event)
        if (!dragged || !('thread' in dragged)) return
        const next = zoneOf(event)
        if (next) {
          event.preventDefault()
          event.dataTransfer.dropEffect = 'move'
        }
        setZone(next)
      }}
      onDragLeave={(event) => {
        const to = event.relatedTarget
        if (!(to instanceof Node && event.currentTarget.contains(to))) setZone(null)
      }}
      onDrop={(event) => {
        const dragged = draggedOver(event)
        setZone(null)
        if (!dragged || !('thread' in dragged) || !zone) return
        event.preventDefault()
        useLayout.getState().openThreadAt(dragged.thread, zone === 'beside' ? 'beside' : slot)
      }}
    >
      {children}
      {zone && (
        <Overlay
          box={zone === 'beside' ? 'inset-y-0 right-0 w-1/2' : 'inset-0'}
          label={zone === 'beside' ? 'Open beside' : 'Open here'}
        />
      )}
    </div>
  )
}
