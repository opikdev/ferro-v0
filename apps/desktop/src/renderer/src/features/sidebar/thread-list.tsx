import type { Thread, ThreadId } from '@ferro/protocol'
import { ArrowDown01Icon, MoreHorizontalIcon } from '@hugeicons/core-free-icons'
import { Fragment, type KeyboardEvent, useEffect, useState } from 'react'
import { useDefaultLayout, usePanelRef } from 'react-resizable-panels'

import { Icon } from '@/components/icon'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuSkeleton,
} from '@/components/ui/sidebar'
import { useSelectedThread } from '@/features/layout/store'
import { SidebarFoot } from '@/features/settings/sidebar-parts'
import { useTasks } from '@/features/tasks/store'
import { isUnread } from '@/features/threads/manage'
import { useThreads } from '@/features/threads/store'
import { cn } from '@/lib/utils'

import { archive, setUnread, setVisibleOrder } from './act'
import { BulkBar } from './bulk-bar'
import { FilterNote } from './filter-menu'
import { frozenOrder, type Group, GROUPS, grouped, isFiltered } from './order'
import { SCROLLER, useRowMotion } from './row-motion'
import { setFolded, useSidebar, useSidebarUi } from './store'
import { ThreadRow } from './thread-row'

/** Past this many rows a group offers the rest on request; ⌘K finds any of them. */
const ROW_LIMIT: Record<Group, number> = { needsYou: 50, working: 50, done: 15 }
const REVEAL_MS = 600
/** A fast daemon answers before placeholders would only flicker. */
const SKELETON_DELAY_MS = 300
const SKELETON_WIDTHS = ['72%', '55%', '80%', '62%'] as const

/** A folded section is its header alone: the label row and the section's padding. */
const FOLDED_PX = 38
/** An open section shows at least its header and one row; dragged smaller, it folds. */
const MIN_OPEN_PX = 88
/** The nav's height before it's first measured. */
const NAV_PX = 84
/**
 * Where the sections' sizes are kept between launches, one layout per set of sections shown.
 * Named for the cards they once were, so saved sizes carry over.
 */
const LAYOUT_ID = 'ferro.sidebar.cards'
const NAV_PANEL = 'nav'
/**
 * Where an open section starts, and returns to on a double-click of the gap under it. The last
 * open section has no default: it takes what the others leave.
 */
const DEFAULT_SIZE: Record<Group, string> = { needsYou: '45%', working: '35%', done: '35%' }

/**
 * Threads by what they need from the user, a section per group, with the nav under them.
 * Drag the gap under a section to resize it; double-click it for the default size; drag a section
 * small to fold it. Space the sections don't use goes to the nav. An empty list says
 * nothing: there is nothing to act on.
 */
export function ThreadList() {
  const threads = useThreads((state) => state.threads)
  const loaded = useThreads((state) => state.loaded)
  const tasks = useTasks((state) => state.tasks)
  const current = useSelectedThread()
  const hiddenProjects = useSidebar((sidebar) => sidebar.hiddenProjects)
  const hiddenProviders = useSidebar((sidebar) => sidebar.hiddenProviders)
  const folded = useSidebar((sidebar) => sidebar.folded)
  const [hovered, setHovered] = useState(false)

  const filter = { hiddenProjects, hiddenProviders }
  const live = grouped(threads, tasks, filter)
  const groups = useStableGroups(live, hovered)
  const order = GROUPS.flatMap(({ id }) =>
    folded[id] ? [] : groups[id].slice(0, ROW_LIMIT[id]).map((thread) => thread.id),
  )
  const tabStop = current !== null && order.includes(current) ? current : order[0]
  const motion = useRowMotion()
  const shown = loaded ? GROUPS.filter(({ id }) => groups[id].length > 0).map(({ id }) => id) : []

  useEffect(() => setVisibleOrder(order))
  useReveal(current, live)

  return (
    <div
      ref={motion}
      role="presentation"
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onKeyDown={moveFocus}
      className="relative flex min-h-0 flex-1 flex-col gap-1.5"
    >
      {isFiltered(filter) && <FilterNote />}
      {!loaded && <Placeholders />}
      {/* A new set of sections starts from the layout saved for that set. */}
      <Cards key={shown.join(' ')} shown={shown} groups={groups} tabStop={tabStop} />
    </div>
  )
}

/**
 * The group sections and the nav, resizable, their sizes kept between launches. Defaults are
 * read once, on mount: the last open section has none and takes what the others leave.
 */
function Cards({
  shown,
  groups,
  tabStop,
}: {
  shown: readonly Group[]
  groups: Record<Group, Thread[]>
  tabStop: ThreadId | undefined
}) {
  const folded = useSidebar((sidebar) => sidebar.folded)
  const [navPx, setNavPx] = useState(NAV_PX)
  const [defaults] = useState(() => {
    const filler = shown.findLast((id) => !folded[id])
    return Object.fromEntries(
      shown.map((id) => [
        id,
        folded[id] ? FOLDED_PX : id === filler ? undefined : DEFAULT_SIZE[id],
      ]),
    )
  })
  const layout = useDefaultLayout({
    id: LAYOUT_ID,
    panelIds: [...shown, NAV_PANEL],
    storage: localStorage,
  })
  const navContent = useHeight(setNavPx)
  // Which panels are at header height right now, apart from what the folds ask for.
  const [collapsed, setCollapsed] = useState(() => ({ ...folded }))
  // The nav may grow while every section is folded or about to be. It gives the height back
  // only once a section has actually opened, so the height never lands in a section nobody opened.
  const navGrows = shown.every((id) => folded[id] || collapsed[id])

  return (
    <ResizablePanelGroup
      orientation="vertical"
      defaultLayout={layout.defaultLayout}
      onLayoutChanged={layout.onLayoutChanged}
      className="min-h-0 flex-1"
    >
      {shown.map((id) => (
        <Fragment key={id}>
          <GroupPanel
            group={id}
            threads={groups[id]}
            tabStop={tabStop}
            defaultSize={defaults[id]}
            onCollapse={(to) => setCollapsed((was) => ({ ...was, [id]: to }))}
          />
          <ResizableHandle />
        </Fragment>
      ))}
      <ResizablePanel
        id={NAV_PANEL}
        minSize={navPx}
        // Only with every section folded does the nav take the height they leave.
        maxSize={navGrows ? undefined : navPx}
        defaultSize={navPx}
        className="relative"
      >
        <SidebarFoot className="h-full" contentRef={navContent} />
        {/* While threads are selected, their actions sit over the nav. */}
        <div className="absolute inset-x-1.5 bottom-1.5">
          <BulkBar />
        </div>
      </ResizablePanel>
    </ResizablePanelGroup>
  )
}

/**
 * Measures an element's height, padding included, as it changes; returns the ref to put on it.
 * The nav can't be dragged smaller than its items.
 */
function useHeight(onHeight: (px: number) => void): (element: HTMLDivElement | null) => void {
  return (element) => {
    if (element === null) return
    const card = element.parentElement
    const padding = card ? Number.parseFloat(getComputedStyle(card).paddingTop) * 2 : 0
    // Deferred a frame: resizing the panel from inside the observer would re-trigger it.
    const observer = new ResizeObserver(() =>
      requestAnimationFrame(() => onHeight(Math.ceil(element.offsetHeight + padding))),
    )
    observer.observe(element)
    return () => observer.disconnect()
  }
}

/** Row shapes while the first list loads, shown only if it takes a moment. */
function Placeholders() {
  const [late, setLate] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), SKELETON_DELAY_MS)
    return () => clearTimeout(timer)
  }, [])
  if (!late) return null
  return (
    <div aria-busy className="flex-none p-1.5">
      <span className="sr-only">Loading threads</span>
      {SKELETON_WIDTHS.map((width) => (
        <SidebarMenuSkeleton key={width} width={width} />
      ))}
    </div>
  )
}

/**
 * A group's section in its panel. Folding it from its header or dragging it small are the same:
 * the panel shrinks to the header and the fold is remembered.
 */
function GroupPanel({
  group,
  threads,
  tabStop,
  defaultSize,
  onCollapse,
}: {
  group: Group
  threads: readonly Thread[]
  tabStop: ThreadId | undefined
  /** Left out, the section takes whatever height the others leave. */
  defaultSize: string | number | undefined
  onCollapse: (collapsed: boolean) => void
}) {
  const folded = useSidebar((sidebar) => sidebar.folded[group])
  const panel = usePanelRef()
  const [all, setAll] = useState(false)
  const label = GROUPS.find(({ id }) => id === group)?.label ?? group
  const rows = all ? threads : threads.slice(0, ROW_LIMIT[group])
  const more = threads.length - rows.length

  // The fold and the panel follow each other: the chevron sets the fold and the panel moves
  // after it; a drag moves the panel and the fold follows.
  useEffect(() => {
    const handle = panel.current
    if (handle === null || handle.isCollapsed() === folded) return
    if (folded) {
      // A frame later, when the nav has taken in that it may grow: folding the last open
      // section before then would push its height into another section.
      const frame = requestAnimationFrame(() => handle.collapse())
      return () => cancelAnimationFrame(frame)
    }
    handle.expand()
    const others = document.querySelectorAll(
      `[data-slot=resizable-panel][id]:not(#${group}):not(#${NAV_PANEL})`,
    )
    const alone = [...others].every(
      (other) => other.getBoundingClientRect().height <= FOLDED_PX + 1,
    )
    // The only open section takes the height the nav gave up; a section folded since it first
    // appeared has no earlier size to go back to.
    if (alone) handle.resize('100%')
    else if (handle.getSize().inPixels <= MIN_OPEN_PX + 1) handle.resize(DEFAULT_SIZE[group])
    return undefined
  }, [folded, group, panel])

  return (
    <ResizablePanel
      id={group}
      panelRef={panel}
      collapsible
      collapsedSize={FOLDED_PX}
      minSize={MIN_OPEN_PX}
      defaultSize={defaultSize}
      onResize={() => {
        const collapsed = panel.current?.isCollapsed()
        if (collapsed === undefined) return
        onCollapse(collapsed)
        if (collapsed !== useSidebar.getState().folded[group]) setFolded(group, collapsed)
      }}
    >
      <Collapsible
        open={!folded}
        onOpenChange={(open) => setFolded(group, !open)}
        // A flex column all the way down, so the rows scroll in whatever height the section gets.
        className="flex h-full min-h-0 flex-col overflow-hidden px-1.5 py-1.5"
      >
        <SidebarGroup className="group/head min-h-0 flex-1">
          <SidebarGroupLabel
            render={
              <CollapsibleTrigger
                onKeyDown={(event) => {
                  if (event.key === 'ArrowLeft') setFolded(group, true)
                  else if (event.key === 'ArrowRight') setFolded(group, false)
                }}
              />
            }
          >
            {label}
            <Badge className="h-4.25 px-1.5 text-[11px] tabular-nums">{threads.length}</Badge>
            {group === 'done' && <UnreadDot threads={threads} />}
            <Icon
              icon={ArrowDown01Icon}
              size="xs"
              className={cn(
                'ml-auto transition-transform duration-(--duration-expand) motion-reduce:transition-none',
                folded && '-rotate-90',
              )}
            />
          </SidebarGroupLabel>
          {group === 'done' && <DoneMenu threads={threads} />}
          <CollapsibleContent
            // The panel slides the height; the list only fades. Kept mounted, so opening has
            // no rows to build first.
            keepMounted
            className="flex h-auto min-h-0 flex-col transition-opacity data-ending-style:h-auto data-starting-style:h-auto"
          >
            <SidebarGroupContent className="flex min-h-0 flex-col">
              <ScrollArea fade className="flex-[0_1_auto]">
                <SidebarMenu aria-label={label}>
                  {rows.map((thread) => (
                    <ThreadRow
                      key={thread.id}
                      thread={thread}
                      group={group}
                      tabStop={thread.id === tabStop}
                    />
                  ))}
                </SidebarMenu>
              </ScrollArea>
              {more > 0 && (
                <Button
                  variant="ghost"
                  onClick={() => setAll(true)}
                  className="h-6.5 w-full flex-none justify-start px-2 text-[12px] text-muted-foreground"
                >
                  Show {more} more
                </Button>
              )}
            </SidebarGroupContent>
          </CollapsibleContent>
        </SidebarGroup>
      </Collapsible>
    </ResizablePanel>
  )
}

/** Something finished that the user hasn't looked at yet, even with Done folded. */
function UnreadDot({ threads }: { threads: readonly Thread[] }) {
  const unread = useThreads((state) => threads.some((thread) => isUnread(thread, state.seen)))
  if (!unread) return null
  return (
    <span className="size-1.5 rounded-full bg-foreground">
      <span className="sr-only">, some new</span>
    </span>
  )
}

/** Done's own actions, in one `⋯` over its header, so the header never changes height. */
function DoneMenu({ threads }: { threads: readonly Thread[] }) {
  const seen = useThreads((state) => state.seen)
  const unread = threads.filter((thread) => isUnread(thread, seen)).map((thread) => thread.id)
  const ids = threads.map((thread) => thread.id)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <SidebarGroupAction
            aria-label="Done actions"
            className="invisible group-hover/head:visible group-has-focus-visible/head:visible aria-expanded:visible"
          />
        }
      >
        <Icon icon={MoreHorizontalIcon} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {unread.length > 0 && (
          <DropdownMenuItem onClick={() => setUnread(unread, false)}>
            Mark all as read
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={() => void archive(ids)}>
          {ids.length === 1 ? 'Archive it' : `Archive all ${ids.length}`}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** ↑ and ↓ move between rows, Home and End to the ends; Tab leaves the list. */
function moveFocus(event: KeyboardEvent<HTMLElement>): void {
  if (event.metaKey || event.ctrlKey || event.altKey) return
  const keys = ['ArrowUp', 'ArrowDown', 'Home', 'End']
  if (!keys.includes(event.key)) return
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-row]')]
  if (rows.length === 0) return
  const at = rows.findIndex((row) => row === document.activeElement)
  const step = event.key === 'ArrowDown' ? 1 : -1
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? rows.length - 1
        : Math.min(rows.length - 1, Math.max(0, at + step))
  rows[next]?.focus()
  event.preventDefault()
}

function orderKey(groups: Record<Group, readonly Thread[]>): string {
  return GROUPS.map(({ id }) => groups[id].map((thread) => thread.id).join(',')).join('|')
}

/**
 * While the pointer is over the list, rows keep their places, so the one about to be clicked
 * doesn't jump; the order catches up once it leaves. Fresh titles and states always show.
 */
function useStableGroups(live: Record<Group, Thread[]>, frozen: boolean): Record<Group, Thread[]> {
  const [order, setOrder] = useState(() => idsOf(live))
  const next = frozen ? held(order, idsOf(live)) : idsOf(live)
  if (orderKey(toThreads(next, live)) !== orderKey(toThreads(order, live))) setOrder(next)
  return toThreads(next, live)
}

type Ids = Record<Group, string[]>

function idsOf(groups: Record<Group, readonly Thread[]>): Ids {
  return {
    needsYou: groups.needsYou.map((thread) => thread.id),
    working: groups.working.map((thread) => thread.id),
    done: groups.done.map((thread) => thread.id),
  }
}

function held(previous: Ids, live: Ids): Ids {
  return {
    needsYou: frozenOrder(previous.needsYou, live.needsYou),
    working: frozenOrder(previous.working, live.working),
    done: frozenOrder(previous.done, live.done),
  }
}

function toThreads(ids: Ids, live: Record<Group, Thread[]>): Record<Group, Thread[]> {
  const pick = (group: Group) =>
    ids[group].flatMap((id) => live[group].find((thread) => thread.id === id) ?? [])
  return { needsYou: pick('needsYou'), working: pick('working'), done: pick('done') }
}

/**
 * A thread opened from elsewhere (⌘K, ⌘J, a notification) is never left hidden: its group
 * unfolds, the row scrolls into view and flashes once.
 */
function useReveal(current: ThreadId | null, groups: Record<Group, Thread[]>): void {
  const group = GROUPS.find(({ id }) => groups[id].some((thread) => thread.id === current))?.id
  useEffect(() => {
    if (current === null || group === undefined) return
    const row = document.querySelector<HTMLElement>(`[data-row="${current}"]`)
    const hidden = useSidebar.getState().folded[group] || row === null || !inView(row)
    if (!hidden) return
    setFolded(group, false)
    useSidebarUi.setState({ revealed: current })
    requestAnimationFrame(() =>
      document.querySelector(`[data-row="${current}"]`)?.scrollIntoView({ block: 'nearest' }),
    )
    const timer = setTimeout(() => useSidebarUi.setState({ revealed: null }), REVEAL_MS)
    return () => clearTimeout(timer)
  }, [current, group])
}

function inView(row: HTMLElement): boolean {
  const box = row.getBoundingClientRect()
  const scroller = row.closest(SCROLLER)?.getBoundingClientRect()
  return scroller === undefined || (box.top >= scroller.top && box.bottom <= scroller.bottom)
}
