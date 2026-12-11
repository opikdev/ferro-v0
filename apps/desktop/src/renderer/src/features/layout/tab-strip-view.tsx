import { ArrowDown01Icon, Cancel01Icon, PlusSignIcon } from '@hugeicons/core-free-icons'
import {
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'

import { Icon, IconAction } from '@/components/icon'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useThreads } from '@/features/threads/store'
import { cn } from '@/lib/utils'

import { KIND_INFO } from './kinds'
import { canCloseTab } from './layout'
import { useLayout } from './store'
import { TabMenuItems } from './tab-menu'
import { type TabTitle, tabTitle } from './tab-title'
import { activeTab, type Tab, type TabStrip, tabId } from './tabs'
import type { CardId } from './tree'

const TAB_DRAG_TYPE = 'application/x-ferro-tab'
/** How far from an edge the strip fades the tabs it scrolls past. */
const FADE = '16px'
const NO_FADE = '0px'

function draggedTab(event: DragEvent): number | undefined {
  if (!event.dataTransfer.types.includes(TAB_DRAG_TYPE)) return undefined
  const id = Number(event.dataTransfer.getData(TAB_DRAG_TYPE))
  return Number.isInteger(id) ? id : undefined
}

/** The slot a drag over `tab` points at: before it on its left half, else after it. */
function slotAt(event: DragEvent, index: number): number {
  const rect = event.currentTarget.getBoundingClientRect()
  return event.clientX < rect.left + rect.width / 2 ? index : index + 1
}

/** Each tab's title, kept in step with the threads it names. */
function useTitles(strip: TabStrip): TabTitle[] {
  const threads = useThreads((state) => state.threads)
  const loaded = useThreads((state) => state.loaded)
  const anchor = useLayout((layout) => layout.anchor)
  return strip.tabs.map((tab) => tabTitle(tab, { threads, anchor, loaded }))
}

interface TabStripViewProps {
  card: CardId
  strip: TabStrip
  /** Idle labels step back in cards the user isn't in. */
  focused: boolean
}

/**
 * The card's tabs, then + for a new one. When they don't fit they scroll, and a list of them all
 * shows at the end. Drag a tab to reorder it or onto another card's tabs to move it there.
 */
export function TabStripView({ card, strip, focused }: TabStripViewProps) {
  const moveTab = useLayout((layout) => layout.moveTab)
  const openTab = useLayout((layout) => layout.openTab)
  const selectTab = useLayout((layout) => layout.selectTab)
  const [dropIndex, setDropIndex] = useState<number | null>(null)
  const [fade, setFade] = useState({ start: false, end: false })
  const scroller = useRef<HTMLDivElement>(null)
  const titles = useTitles(strip)
  const active = activeTab(strip).id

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

  // A roving tablist: arrows move focus, Enter or Space opens, Delete closes.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const tabs = [...(scroller.current?.querySelectorAll<HTMLElement>('[role=tab]') ?? [])]
    const at = tabs.findIndex((each) => each === document.activeElement)
    if (at < 0) return
    const targets: Record<string, number> = {
      ArrowLeft: at - 1,
      ArrowRight: at + 1,
      Home: 0,
      End: tabs.length - 1,
    }
    const target = targets[event.key]
    if (target !== undefined) {
      tabs[(target + tabs.length) % tabs.length]?.focus()
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      const tab = strip.tabs[at]
      if (tab) useLayout.getState().closeTab(card, tab.id)
    } else return
    event.preventDefault()
  }

  const style: CSSProperties & Record<'--fade-start' | '--fade-end', string> = {
    '--fade-start': fade.start ? FADE : NO_FADE,
    '--fade-end': fade.end ? FADE : NO_FADE,
  }

  return (
    <div
      className="flex min-w-0 flex-1 items-center gap-0.5"
      onDragOver={(event) => allowDrop(event, strip.tabs.length)}
      onDragLeave={() => setDropIndex(null)}
      onDrop={(event) => drop(event, strip.tabs.length)}
    >
      <div
        ref={scroller}
        role="tablist"
        aria-label="Card tabs"
        tabIndex={-1}
        onKeyDown={onKeyDown}
        onScroll={measure}
        className="flex min-w-0 scroll-fade-x items-center gap-0.5 overflow-x-auto"
        style={style}
      >
        {strip.tabs.map((tab, index) => (
          <TabButton
            key={tab.id}
            card={card}
            tab={tab}
            title={titles[index] ?? tabTitle(tab, { threads: [], anchor: null, loaded: false })}
            selected={tab.id === active}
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
      </div>
      <IconAction
        icon={PlusSignIcon}
        label="New tab"
        command="newTab"
        onClick={() => openTab(card)}
        className="flex-none no-drag-region"
      />
      {(fade.start || fade.end) && (
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label="All tabs"
            className="grid size-7 flex-none place-items-center rounded-md text-muted-foreground no-drag-region hover:bg-hover hover:text-foreground"
          >
            <Icon icon={ArrowDown01Icon} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {strip.tabs.map((tab, index) => (
              <DropdownMenuItem key={tab.id} onClick={() => selectTab(card, tab.id)}>
                <Icon icon={tab.kind ? KIND_INFO[tab.kind].icon : PlusSignIcon} />
                <span className="min-w-0 flex-1 truncate">{titles[index]?.label}</span>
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
  card: CardId
  tab: Tab
  title: TabTitle
  selected: boolean
  dim: boolean
  dropBefore: boolean
  onDragOver: (event: DragEvent<HTMLDivElement>) => void
  onDrop: (event: DragEvent<HTMLDivElement>) => void
}

function TabButton({
  card,
  tab,
  title,
  selected,
  dim,
  dropBefore,
  onDragOver,
  onDrop,
}: TabButtonProps) {
  const selectTab = useLayout((layout) => layout.selectTab)
  const closeTab = useLayout((layout) => layout.closeTab)
  const closable = useLayout((layout) => canCloseTab(layout, card, tab.id))
  const [menuOpen, setMenuOpen] = useState(false)
  const info = tab.kind ? KIND_INFO[tab.kind] : undefined
  const idle = dim ? 'text-faint' : 'text-muted-foreground'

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
                'group/tab relative flex h-7 max-w-50 min-w-30 shrink items-center rounded-md no-drag-region',
                selected
                  ? 'bg-raised text-foreground'
                  : cn('hover:bg-hover hover:text-subtle-foreground', idle),
                title.muted && 'text-faint',
              )}
            />
          }
        >
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  role="tab"
                  aria-label={
                    title.mark ? `${title.label}, ${MARK_WORDS[title.mark]}` : title.label
                  }
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.setData(TAB_DRAG_TYPE, String(tab.id))
                    event.dataTransfer.effectAllowed = 'move'
                  }}
                  onClick={() => selectTab(card, tab.id)}
                  // The middle button closes, as in a browser; holding it down mustn't autoscroll.
                  onMouseDown={(event) => {
                    if (event.button === 1) event.preventDefault()
                  }}
                  onAuxClick={(event) => {
                    if (event.button === 1 && closable) closeTab(card, tab.id)
                  }}
                  className={cn(
                    'flex h-full min-w-0 flex-1 items-center gap-1.5 px-2.5',
                    closable && 'group-hover/tab:pr-6.5',
                    closable && selected && 'pr-6.5',
                  )}
                />
              }
            >
              <Icon icon={info?.icon ?? PlusSignIcon} />
              <span className="min-w-0 truncate">{title.label}</span>
              {title.mark && <Mark mark={title.mark} />}
            </TooltipTrigger>
            <TooltipContent>{title.hint}</TooltipContent>
          </Tooltip>
          {closable && (
            <button
              type="button"
              aria-label={`Close ${title.label}`}
              tabIndex={-1}
              onClick={() => closeTab(card, tab.id)}
              className={cn(
                'absolute right-1 grid size-5 place-items-center rounded-xs text-subtle-foreground group-hover/tab:opacity-100 hover:text-foreground',
                selected ? 'opacity-100' : 'opacity-0',
              )}
            >
              <Icon icon={Cancel01Icon} className="size-3" />
            </button>
          )}
        </ContextMenuTrigger>
        <ContextMenuContent>
          <TabMenuItems card={card} tab={tab} onDone={() => setMenuOpen(false)} />
        </ContextMenuContent>
      </ContextMenu>
    </>
  )
}

const MARK_WORDS: Readonly<Record<NonNullable<TabTitle['mark']>, string>> = {
  needsYou: 'needs you',
  working: 'working',
}

/** A thread that needs the user, or is working; the tab's name says it in words. */
function Mark({ mark }: { mark: NonNullable<TabTitle['mark']> }) {
  return (
    <span
      aria-hidden
      className={cn(
        'size-1.5 flex-none rounded-full',
        mark === 'needsYou' ? 'bg-attention' : 'bg-progress',
      )}
    />
  )
}
