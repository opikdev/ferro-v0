import { ArrowDown01Icon, Cancel01Icon, FoldHorizontalIcon } from '@hugeicons/core-free-icons'
import {
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTriageCount } from '@/features/tasks/store'
import { useThreads } from '@/features/threads/store'
import { cn } from '@/lib/utils'

import { type Slot, toolsKey } from './columns'
import { draggedOver, startDrag } from './drag'
import { tabInfo } from './kinds'
import { useLayout } from './store'
import { TabMenuItems } from './tab-menu'
import { activeTab, type Tab, type TabId, type TabStrip } from './tabs'
import type { CardId } from './tree'

/** How far from an edge the strip fades the tabs it scrolls past. */
const FADE = '16px'
const NO_FADE = '0px'

/** The slot a drag over `tab` points at: before it on its left half, else after it. */
function slotAt(event: DragEvent, index: number): number {
  const rect = event.currentTarget.getBoundingClientRect()
  return event.clientX < rect.left + rect.width / 2 ? index : index + 1
}

interface TabStripViewProps {
  slot: Slot
  /** The card drawing the strip; `SHEET_CARD` for the sheet. */
  card: CardId
  strip: TabStrip
  /** Tabs of cards with no room to show, drawn here until there is. */
  folded: ReadonlySet<TabId>
  /** Idle labels step back in cards the user isn't in. */
  focused: boolean
  /** Sits right after the tabs, such as the button for another. */
  after?: ReactNode
}

/**
 * A tool card's tabs. When they don't fit they scroll, and a list of them all shows at the end.
 * Drag a tab to reorder it, or onto another tool card of the column to move it there.
 */
export function TabStripView({ slot, card, strip, folded, focused, after }: TabStripViewProps) {
  const moveTab = useLayout((layout) => layout.moveTab)
  const selectTab = useLayout((layout) => layout.selectTab)
  const column = useLayout((layout) => toolsKey(layout.columns[slot]?.thread ?? null))
  const [dropIndex, setDropIndex] = useState<number | null>(null)
  const [fade, setFade] = useState({ start: false, end: false })
  const scroller = useRef<HTMLDivElement>(null)
  const active = activeTab(strip).id
  // Folded tabs come after the card's own; a drop lands among the own ones.
  const own = strip.tabs.filter((tab) => !folded.has(tab.id)).length

  const measure = () => {
    const element = scroller.current
    if (!element) return
    const start = element.scrollLeft > 0
    const end = element.scrollLeft + element.clientWidth < element.scrollWidth - 1
    setFade((current) =>
      current.start === start && current.end === end ? current : { start, end },
    )
  }

  useLayoutEffect(() => {
    const element = scroller.current
    if (!element) return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    for (const child of element.children) observer.observe(child)
    return () => observer.disconnect()
  })

  useEffect(() => {
    scroller.current
      ?.querySelector(`[data-tab="${active}"]`)
      ?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' })
  }, [active])

  const ours = (event: DragEvent) => {
    const dragged = draggedOver(event)
    return dragged && 'tab' in dragged && dragged.column === column ? dragged : null
  }

  const allowDrop = (event: DragEvent, index: number) => {
    if (!ours(event)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    setDropIndex(Math.min(index, own))
  }

  const drop = (event: DragEvent, index: number) => {
    const dragged = ours(event)
    setDropIndex(null)
    if (!dragged) return
    event.preventDefault()
    event.stopPropagation()
    moveTab(slot, dragged.tab, card, Math.min(index, own))
  }

  // Tabs gives the roving tablist: arrows move focus, Enter or Space opens. Delete closes.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Delete' && event.key !== 'Backspace') return
    const tabs = [...(scroller.current?.querySelectorAll<HTMLElement>('[role=tab]') ?? [])]
    const at = tabs.findIndex((each) => each === document.activeElement)
    const tab = strip.tabs[at]
    if (!tab) return
    useLayout.getState().closeTab(slot, tab.id)
    event.preventDefault()
  }

  const style: CSSProperties & Record<'--fade-start' | '--fade-end', string> = {
    '--fade-start': fade.start ? FADE : NO_FADE,
    '--fade-end': fade.end ? FADE : NO_FADE,
  }

  return (
    <div
      className="flex min-w-0 flex-1 items-center gap-0.5"
      onDragOver={(event) => allowDrop(event, own)}
      onDragLeave={() => setDropIndex(null)}
      onDrop={(event) => drop(event, own)}
    >
      {/* Selecting goes through `selectTab` on each tab's click, so the value never changes here. */}
      <Tabs value={active} onValueChange={() => undefined} className="min-w-0 gap-0">
        <TabsList
          ref={scroller}
          variant="line"
          aria-label="Tools"
          onKeyDown={onKeyDown}
          onScroll={measure}
          className="h-auto w-fit max-w-full scroll-fade-x justify-start gap-0.5 overflow-x-auto p-0 text-inherit group-data-horizontal/tabs:h-auto"
          style={style}
        >
          {strip.tabs.map((tab, index) => (
            <TabButton
              key={tab.id}
              slot={slot}
              card={card}
              tab={tab}
              column={column}
              selected={tab.id === active}
              folded={folded.has(tab.id)}
              dim={!focused}
              dropBefore={dropIndex === index}
              onDragOver={(event) => {
                event.stopPropagation()
                allowDrop(event, slotAt(event, index))
              }}
              onDrop={(event) => drop(event, slotAt(event, index))}
            />
          ))}
          {dropIndex === strip.tabs.length && <InsertLine />}
        </TabsList>
      </Tabs>
      {after}
      {(fade.start || fade.end) && (
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label="All tabs"
            render={
              <Button
                variant="ghost"
                size="icon"
                className="flex-none text-muted-foreground no-drag-region"
              />
            }
          >
            <Icon icon={ArrowDown01Icon} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {strip.tabs.map((tab) => (
              <DropdownMenuItem key={tab.id} onClick={() => selectTab(slot, card, tab.id)}>
                <Icon icon={tabInfo(tab.kind).icon} />
                <span className="min-w-0 flex-1 truncate">{tabInfo(tab.kind).label}</span>
                {tab.id === active && (
                  <span className="size-1.5 flex-none rounded-full bg-foreground">
                    <span className="sr-only">Showing</span>
                  </span>
                )}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  )
}

/** Where a dragged tab will land. */
function InsertLine() {
  return <span aria-hidden className="h-5 w-0.5 flex-none rounded-full bg-foreground" />
}

interface TabButtonProps {
  slot: Slot
  card: CardId
  tab: Tab
  column: string
  selected: boolean
  folded: boolean
  dim: boolean
  dropBefore: boolean
  onDragOver: (event: DragEvent<HTMLDivElement>) => void
  onDrop: (event: DragEvent<HTMLDivElement>) => void
}

function TabButton({
  slot,
  card,
  tab,
  column,
  selected,
  folded,
  dim,
  dropBefore,
  onDragOver,
  onDrop,
}: TabButtonProps) {
  const selectTab = useLayout((layout) => layout.selectTab)
  const closeTab = useLayout((layout) => layout.closeTab)
  const [menuOpen, setMenuOpen] = useState(false)
  const info = tabInfo(tab.kind)
  const idle = dim ? 'text-faint' : 'text-muted-foreground'
  const project = useThreads((state) => state.threads.find((each) => each.id === column)?.project)
  const triage = useTriageCount(tab.kind === 'tasks' && project !== undefined ? project : null)
  // Shown while Tasks is out of sight, so new suggestions and filed follow-ups aren't missed.
  const waiting = !selected && triage > 0 ? `${triage} waiting in Triage` : null

  return (
    <>
      {dropBefore && <InsertLine />}
      <ContextMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <ContextMenuTrigger
          render={
            <div
              data-tab={tab.id}
              onDragOver={onDragOver}
              onDrop={onDrop}
              className={cn(
                'group/tab relative flex h-7 max-w-44 min-w-24 shrink items-center rounded-md no-drag-region',
                selected
                  ? 'bg-raised text-foreground'
                  : cn('hover:bg-hover hover:text-subtle-foreground', idle),
              )}
            />
          }
        >
          <Tooltip>
            <TooltipTrigger
              render={
                <TabsTrigger
                  value={tab.id}
                  aria-label={[info.label, waiting, folded && 'folded here for room']
                    .filter(Boolean)
                    .join(', ')}
                  draggable={!folded}
                  onDragStart={(event) => startDrag(event, { tab: tab.id, column })}
                  onClick={() => selectTab(slot, card, tab.id)}
                  // The middle button closes, as in a browser; holding it down mustn't autoscroll.
                  onMouseDown={(event) => {
                    if (event.button === 1) event.preventDefault()
                  }}
                  onAuxClick={(event) => {
                    if (event.button === 1) closeTab(slot, tab.id)
                  }}
                  // Room for × always, so a tab keeps its width when hovering shows it.
                  className="h-full min-w-0 flex-1 justify-start gap-1.5 rounded-none border-0 bg-transparent px-2.5 pr-6.5 text-[13px] font-normal text-inherit after:hidden hover:text-inherit dark:text-inherit dark:hover:text-inherit data-active:text-inherit data-active:shadow-none group-data-[variant=line]/tabs-list:data-active:bg-transparent dark:data-active:bg-transparent dark:data-active:text-inherit"
                />
              }
            >
              <Icon icon={info.icon} />
              <span className="min-w-0 truncate">{info.label}</span>
              {waiting && (
                <span aria-hidden className="size-1.5 flex-none rounded-full bg-primary" />
              )}
              {folded && <Icon icon={FoldHorizontalIcon} size="xs" className="text-faint" />}
            </TooltipTrigger>
            <TooltipContent>
              {folded ? `${info.purpose}. Its card returns when there's room.` : info.purpose}
              {waiting && ` · ${waiting}`}
            </TooltipContent>
          </Tooltip>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Close ${info.label}`}
            tabIndex={-1}
            onClick={() => closeTab(slot, tab.id)}
            className={cn(
              'absolute right-1 size-5 rounded-xs text-subtle-foreground group-hover/tab:opacity-100 hover:bg-transparent hover:text-foreground',
              selected ? 'opacity-100' : 'opacity-0',
            )}
          >
            <Icon icon={Cancel01Icon} className="size-3" />
          </Button>
        </ContextMenuTrigger>
        <ContextMenuContent>
          <TabMenuItems slot={slot} card={card} tab={tab} onDone={() => setMenuOpen(false)} />
        </ContextMenuContent>
      </ContextMenu>
    </>
  )
}
