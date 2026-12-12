import type { Thread } from '@ferro/protocol'
import { type KeyboardEvent, useEffect, useRef } from 'react'
import { useShallow } from 'zustand/react/shallow'

import { Icon } from '@/components/icon'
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
    <div role="tabpanel" className="grid flex-1 place-items-center overflow-auto p-5">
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
              <button
                key={kind}
                type="button"
                title={`${elsewhere ? `${info.label} is open: go to it` : info.purpose} (${index + 1})`}
                onClick={() => choose(kind)}
                className="relative flex h-20 w-24 flex-col items-center justify-center gap-2 rounded-[10px] bg-raised text-[12.5px] text-subtle-foreground hover:bg-hover hover:text-foreground focus-visible:bg-hover focus-visible:text-foreground focus-visible:outline-none"
              >
                <Icon icon={info.icon} />
                {info.label}
                {elsewhere && (
                  <span
                    aria-hidden
                    className="absolute top-2 right-2 size-1.5 rounded-full bg-current"
                  />
                )}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
