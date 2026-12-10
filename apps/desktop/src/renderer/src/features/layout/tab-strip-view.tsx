import { Cancel01Icon, PlusSignIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { type DragEvent, useState } from 'react'

import { IconAction } from '@/components/icon-action'
import { cn } from '@/lib/utils'

import { KIND_INFO } from './kinds'
import { useLayout } from './store'
import { activeTab, type Tab, type TabStrip, tabId } from './tabs'
import type { CardId } from './tree'

const TAB_DRAG_TYPE = 'application/x-ferro-tab'

function draggedTab(event: DragEvent): number | undefined {
  if (!event.dataTransfer.types.includes(TAB_DRAG_TYPE)) return undefined
  const id = Number(event.dataTransfer.getData(TAB_DRAG_TYPE))
  return Number.isInteger(id) ? id : undefined
}

interface TabStripViewProps {
  card: CardId
  strip: TabStrip
}

/** The card's tabs; drag one to reorder it or onto another card's tabs to move it there. */
export function TabStripView({ card, strip }: TabStripViewProps) {
  const openTab = useLayout((layout) => layout.openTab)
  const moveTab = useLayout((layout) => layout.moveTab)
  const [dropIndex, setDropIndex] = useState<number | null>(null)
  const active = activeTab(strip).id

  const allowDrop = (event: DragEvent, index: number) => {
    if (!event.dataTransfer.types.includes(TAB_DRAG_TYPE)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    setDropIndex(index)
  }

  const drop = (event: DragEvent, index: number) => {
    event.preventDefault()
    event.stopPropagation()
    setDropIndex(null)
    const id = draggedTab(event)
    if (id !== undefined) moveTab(tabId(id), card, index)
  }

  return (
    <div
      className="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden"
      onDragOver={(event) => allowDrop(event, strip.tabs.length)}
      onDragLeave={() => setDropIndex(null)}
      onDrop={(event) => drop(event, strip.tabs.length)}
    >
      <div role="tablist" aria-label="Card tabs" className="flex min-w-0 items-center gap-0.5">
        {strip.tabs.map((tab, index) => (
          <TabButton
            key={tab.id}
            card={card}
            tab={tab}
            selected={tab.id === active}
            closable={strip.tabs.length > 1}
            dropTarget={dropIndex === index}
            onDragOver={(event) => {
              event.stopPropagation()
              allowDrop(event, index)
            }}
            onDrop={(event) => drop(event, index)}
          />
        ))}
      </div>
      <IconAction
        icon={PlusSignIcon}
        label="New tab"
        onClick={() => openTab(card)}
        className="text-muted-foreground no-drag-region"
      />
    </div>
  )
}

interface TabButtonProps {
  card: CardId
  tab: Tab
  selected: boolean
  closable: boolean
  dropTarget: boolean
  onDragOver: (event: DragEvent) => void
  onDrop: (event: DragEvent) => void
}

function TabButton({
  card,
  tab,
  selected,
  closable,
  dropTarget,
  onDragOver,
  onDrop,
}: TabButtonProps) {
  const selectTab = useLayout((layout) => layout.selectTab)
  const closeTab = useLayout((layout) => layout.closeTab)
  const info = tab.kind ? KIND_INFO[tab.kind] : undefined
  const label = info?.label ?? 'New tab'

  return (
    <div
      className={cn(
        'group/tab flex h-7 min-w-0 shrink items-center rounded-md no-drag-region',
        selected
          ? 'bg-raised text-foreground'
          : 'text-muted-foreground hover:bg-hover hover:text-subtle-foreground',
        dropTarget && 'ring-1 ring-ring',
      )}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <button
        type="button"
        role="tab"
        aria-selected={selected}
        draggable
        onDragStart={(event) => {
          event.dataTransfer.setData(TAB_DRAG_TYPE, String(tab.id))
          event.dataTransfer.effectAllowed = 'move'
        }}
        onClick={() => selectTab(card, tab.id)}
        className="flex h-full min-w-0 items-center gap-1.5 pr-1 pl-2.5 outline-none focus-visible:underline"
      >
        {info && (
          <HugeiconsIcon icon={info.icon} size={14} strokeWidth={1.5} className="flex-none" />
        )}
        <span className="truncate">{label}</span>
      </button>
      {closable && (
        <button
          type="button"
          aria-label={`Close ${label}`}
          onClick={() => closeTab(card, tab.id)}
          className={cn(
            'mr-1 grid size-5 flex-none place-items-center rounded-sm hover:bg-selected',
            selected
              ? 'opacity-100'
              : 'opacity-0 group-hover/tab:opacity-100 focus-visible:opacity-100',
          )}
        >
          <HugeiconsIcon icon={Cancel01Icon} size={12} strokeWidth={1.75} />
        </button>
      )}
    </div>
  )
}
