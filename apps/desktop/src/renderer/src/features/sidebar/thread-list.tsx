import type { Thread, ThreadId } from '@ferro/protocol'
import { ArrowDown01Icon, MoreHorizontalIcon } from '@hugeicons/core-free-icons'
import { type KeyboardEvent, useEffect, useState } from 'react'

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
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuSkeleton,
} from '@/components/ui/sidebar'
import { useTasks } from '@/features/tasks/store'
import { isUnread } from '@/features/threads/manage'
import { useThreads } from '@/features/threads/store'
import { cn } from '@/lib/utils'

import { archive, setUnread, setVisibleOrder } from './act'
import { SIDEBAR_CARD } from './card'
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

/**
 * Threads by what they need from the user. Needs you and Working scroll; Done is docked at the
 * foot, folded until wanted, so finished work never pushes live work out of sight. An empty
 * list says nothing: there is nothing to act on.
 */
export function ThreadList() {
  const threads = useThreads((state) => state.threads)
  const loaded = useThreads((state) => state.loaded)
  const tasks = useTasks((state) => state.tasks)
  const current = useThreads((state) => (state.composing ? null : state.current))
  const hiddenProjects = useSidebar((sidebar) => sidebar.hiddenProjects)
  const hiddenRuntimes = useSidebar((sidebar) => sidebar.hiddenRuntimes)
  const folded = useSidebar((sidebar) => sidebar.folded)
  const [hovered, setHovered] = useState(false)

  const filter = { hiddenProjects, hiddenRuntimes }
  const live = grouped(threads, tasks, filter)
  const groups = useStableGroups(live, hovered)
  const order = GROUPS.flatMap(({ id }) =>
    folded[id] ? [] : groups[id].slice(0, ROW_LIMIT[id]).map((thread) => thread.id),
  )
  const tabStop = current !== null && order.includes(current) ? current : order[0]
  const motion = useRowMotion()

  useEffect(() => setVisibleOrder(order))
  useReveal(current, live)

  if (!loaded) return <Placeholders />
  const shown = GROUPS.filter(({ id }) => groups[id].length > 0)
  // Each card is as tall as its rows until they don't all fit; then the height is shared out
  // evenly, so a short group stays whole and a long one scrolls in what's left.
  const rows = [
    ...(isFiltered(filter) ? ['auto'] : []),
    ...shown.map(() => 'minmax(0, max-content)'),
  ]
  return (
    <div
      ref={motion}
      role="presentation"
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onKeyDown={moveFocus}
      style={{ gridTemplateRows: rows.join(' ') }}
      className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] content-start gap-1.5"
    >
      {isFiltered(filter) && <FilterNote />}
      {shown.map(({ id }) => (
        <GroupSection key={id} group={id} threads={groups[id]} tabStop={tabStop} />
      ))}
    </div>
  )
}

/** Row shapes while the first list loads, shown only if it takes a moment. */
function Placeholders() {
  const [late, setLate] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), SKELETON_DELAY_MS)
    return () => clearTimeout(timer)
  }, [])
  if (!late) return <div className="flex-1" />
  return (
    <div aria-busy className={cn(SIDEBAR_CARD, 'flex-none p-1.5')}>
      <span className="sr-only">Loading threads</span>
      {SKELETON_WIDTHS.map((width) => (
        <SidebarMenuSkeleton key={width} width={width} />
      ))}
    </div>
  )
}

function GroupSection({
  group,
  threads,
  tabStop,
}: {
  group: Group
  threads: readonly Thread[]
  tabStop: ThreadId | undefined
}) {
  const folded = useSidebar((sidebar) => sidebar.folded[group])
  const [all, setAll] = useState(false)
  const label = GROUPS.find(({ id }) => id === group)?.label ?? group
  const rows = all ? threads : threads.slice(0, ROW_LIMIT[group])
  const more = threads.length - rows.length
  const menu = (
    <SidebarMenu aria-label={label}>
      {rows.map((thread) => (
        <ThreadRow key={thread.id} thread={thread} group={group} tabStop={thread.id === tabStop} />
      ))}
    </SidebarMenu>
  )

  return (
    <Collapsible
      open={!folded}
      onOpenChange={(open) => setFolded(group, !open)}
      // A flex column all the way down, so the rows scroll in whatever height the card gets.
      className={cn(SIDEBAR_CARD, 'flex min-h-0 flex-col px-1.5 py-1.5')}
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
        <CollapsibleContent className="flex min-h-0 flex-col">
          <SidebarGroupContent className="flex min-h-0 flex-col">
            <ScrollArea fade className="flex-[0_1_auto]">
              {menu}
            </ScrollArea>
            {more > 0 && (
              <Button
                variant="ghost"
                onClick={() => setAll(true)}
                className="h-6.5 w-full justify-start px-2 text-[12px] text-muted-foreground"
              >
                Show {more} more
              </Button>
            )}
          </SidebarGroupContent>
        </CollapsibleContent>
      </SidebarGroup>
    </Collapsible>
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
