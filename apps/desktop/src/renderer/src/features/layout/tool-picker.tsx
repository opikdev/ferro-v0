import type { Thread } from '@ferro/protocol'
import { type KeyboardEvent, useEffect, useRef } from 'react'
import { useShallow } from 'zustand/react/shallow'

import { Icon } from '@/components/icon'
import { Item } from '@/components/ui/item'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useThreads } from '@/features/threads/store'

import { type Slot, toolsAt, toolTabs } from './columns'
import { KIND_INFO, kindApplies, TOOL_KINDS } from './kinds'
import { useIsHere } from './place'
import { useLayout } from './store'
import type { Tab, ToolKind } from './tabs'
import type { CardId } from './tree'

/**
 * A new tab: which tool it shows. Picking one already open in the column brings that one up
 * instead, since a column has one of each.
 */
export function ToolPicker({
  slot,
  card,
  tab,
  thread,
}: {
  slot: Slot
  card: CardId
  tab: Tab
  thread: Thread | null
}) {
  const projects = useThreads((state) => state.projects)
  const open = useLayout(
    useShallow((layout) =>
      toolTabs(toolsAt(layout, slot)).flatMap(({ tab: each }) => each.kind ?? []),
    ),
  )
  const pickTool = useLayout((layout) => layout.pickTool)
  const here = useIsHere({ slot, card, tab: tab.id })
  const list = useRef<HTMLDivElement>(null)
  const kinds = TOOL_KINDS.filter((kind) => kindApplies(kind, thread, projects))
  const choose = (kind: ToolKind) => pickTool(slot, tab.id, kind)

  useEffect(() => {
    if (here && !list.current?.contains(document.activeElement))
      list.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [here])

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const buttons = [...(list.current?.querySelectorAll('button') ?? [])]
    const at = buttons.findIndex((button) => button === document.activeElement)
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    const digit = Number(event.key)
    if (step !== undefined) buttons[(at + step + buttons.length) % buttons.length]?.focus()
    else if (Number.isInteger(digit) && digit >= 1 && digit <= kinds.length) {
      const kind = kinds[digit - 1]
      if (kind) choose(kind)
    } else return
    event.preventDefault()
  }

  return (
    <ScrollArea role="tabpanel" className="flex-1">
      <div className="grid min-h-full place-items-center p-5">
        <div>
          <h2 id={`picker-${tab.id}`} className="mb-3 text-center text-xs text-muted-foreground">
            Open in this card
          </h2>
          <div
            ref={list}
            role="toolbar"
            tabIndex={-1}
            aria-labelledby={`picker-${tab.id}`}
            onKeyDown={onKeyDown}
            className="flex max-w-[calc(3*96px+2*8px)] flex-wrap justify-center gap-2"
          >
            {kinds.map((kind, index) => {
              const info = KIND_INFO[kind]
              const elsewhere = open.includes(kind)
              return (
                <Tooltip key={kind}>
                  <Item
                    render={
                      <TooltipTrigger render={<button type="button" aria-label={info.label} />} />
                    }
                    onClick={() => choose(kind)}
                    className="relative h-20 w-24 flex-col flex-nowrap justify-center gap-2 rounded-[10px] bg-raised px-0 py-0 text-subtle-foreground hover:bg-hover hover:text-foreground focus-visible:border-transparent focus-visible:bg-hover focus-visible:text-foreground focus-visible:ring-0 focus-visible:outline-none"
                  >
                    <Icon icon={info.icon} />
                    {info.label}
                    {elsewhere && (
                      <span
                        aria-hidden
                        className="absolute top-2 right-2 size-1.5 rounded-full bg-current"
                      />
                    )}
                  </Item>
                  <TooltipContent>
                    {`${elsewhere ? `${info.label} is open: go to it` : info.purpose} (${index + 1})`}
                  </TooltipContent>
                </Tooltip>
              )
            })}
          </div>
        </div>
      </div>
    </ScrollArea>
  )
}
