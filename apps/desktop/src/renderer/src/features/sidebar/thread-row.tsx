import type { Line, Project, Thread } from '@ferro/protocol'
import {
  Archive02Icon,
  CheckListIcon,
  Loading03Icon,
  Message01Icon,
  MoreHorizontalIcon,
  Pin02Icon,
  SquareIcon,
  PinOffIcon,
  StopIcon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { type CSSProperties, type KeyboardEvent, useState } from 'react'

import { Icon } from '@/components/icon'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from '@/components/ui/sidebar'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { startDrag } from '@/features/layout/drag'
import { useOpenThreads, useSelectedThread } from '@/features/layout/store'
import { WORKFLOWS } from '@/features/line/workflows'
import { NeedBadge } from '@/features/tasks/need-badge'
import {
  goalNeed,
  goalSummary,
  needOf,
  pieceStatus,
  piecesOf,
  threadStatus,
} from '@/features/tasks/progress'
import { StatusIcon } from '@/features/tasks/status-icon'
import { useTasks } from '@/features/tasks/store'
import { ago, when } from '@/features/threads/ago'
import { useHasDraft } from '@/features/threads/drafts'
import { isUnread } from '@/features/threads/manage'
import { useNow } from '@/features/threads/now'
import { ProjectTile } from '@/features/threads/project-tile'
import { openThread, projectOf, useThreads } from '@/features/threads/store'
import { cn } from '@/lib/utils'

import {
  archive,
  askDelete,
  clickRow,
  goalFolded,
  setUnread,
  startRename,
  stop,
  toggleGoal,
  togglePin,
  toggleSelected,
} from './act'
import { OpenItems } from './open-items'
import type { Group } from './order'
import { RenameField } from './rename-field'
import { useSidebar, useSidebarUi } from './store'
import { ThreadMenuItems } from './thread-menu'
import { oneLine, TruncatedTitle } from './truncated-title'

/** One hover action's width, and the gaps around the cluster, for the title to make room. */
/** `MouseEvent.button` for the wheel button. */
const MIDDLE_BUTTON = 1

const ACTION_PX = 24
const ACTIONS_INSET_PX = 5
const TITLE_GAP_PX = 6
/** The row's own right padding, which the title already keeps. */
const ROW_PAD_PX = 8

interface RowProps {
  thread: Thread
  group: Group
  /** The one row Tab lands on; the others are reached with the arrow keys. */
  tabStop: boolean
}

/** A thread in the list, with its goal's tasks under it unless folded. */
export function ThreadRow(props: RowProps) {
  const { thread, group } = props
  const folded = useSidebar((sidebar) => sidebar.goalFolds[thread.id] ?? group === 'done')
  const selected = useSidebarUi((ui) => ui.selected.includes(thread.id))
  const tasks = thread.kind === 'goal' && !folded
  const actions = 2 + (thread.state === 'running' || group === 'done' ? 1 : 0)
  // While the actions show, the title ends its ellipsis before them instead of running under.
  const room = ACTIONS_INSET_PX + actions * ACTION_PX + (actions - 1) + TITLE_GAP_PX - ROW_PAD_PX
  const style: CSSProperties & Record<'--row-actions', string> = { '--row-actions': `${room}px` }
  return (
    <SidebarMenuItem
      style={style}
      // Read by index.css, which joins selected rows that touch.
      data-selected={selected || undefined}
      data-tasks={tasks || undefined}
    >
      <Row {...props} />
      {tasks && <GoalTasks goal={thread} />}
    </SidebarMenuItem>
  )
}

function Row({ thread, group, tabStop }: RowProps) {
  const now = useNow()
  const projects = useThreads((state) => state.projects)
  const current = useSelectedThread() === thread.id
  const open = useOpenThreads().includes(thread.id)
  const unread = useThreads((state) => group === 'done' && isUnread(thread, state.seen))
  const tasks = useTasks((state) => state.tasks)
  const threads = useThreads((state) => state.threads)
  const selected = useSidebarUi((ui) => ui.selected.includes(thread.id))
  const renaming = useSidebarUi((ui) => ui.renaming === thread.id)
  const revealed = useSidebarUi((ui) => ui.revealed === thread.id)
  const [menuOpen, setMenuOpen] = useState(false)
  const project = projectOf(projects, thread.project)

  const pieces = thread.kind === 'goal' ? piecesOf(thread, tasks, threads) : []
  const goalIdle = thread.kind === 'goal' && thread.state === 'idle'
  const status = goalIdle ? goalSummary(pieces, tasks) : threadStatus(thread)
  const attention = group === 'needsYou'
  const need = attention ? (goalIdle ? goalNeed(pieces, tasks) : needOf(thread)) : null
  const sub = subLine(thread, group, status.text)
  // The open thread shows its own box; elsewhere a draft would be easy to forget.
  const draft = useHasDraft(thread.id) && !current

  const body = (
    <>
      <span className="flex items-center gap-2">
        {project && <Tile project={project} />}
        {renaming ? (
          <RenameField thread={thread} />
        ) : (
          <TruncatedTitle
            title={thread.title}
            onDoubleClick={() => startRename(thread.id)}
            className="flex-1 group-hover/menu-item:pr-(--row-actions) group-has-focus-visible/menu-item:pr-(--row-actions) group-has-aria-expanded/menu-item:pr-(--row-actions)"
          />
        )}
        <StatusMark thread={thread} unread={unread && !current} open={open && !current} />
      </span>
      {need ? (
        // A waiting row says only which kind of answer it wants; the thread holds the rest.
        <span className="mt-px flex h-4 items-center pl-6.5">
          <NeedBadge need={need} />
        </span>
      ) : (
        <span className="mt-px flex min-w-0 items-center gap-1.5 pl-6.5 text-[12px] leading-4 whitespace-nowrap text-muted-foreground">
          {thread.kind === 'goal' && <Icon icon={CheckListIcon} size="xs" />}
          {thread.kind !== 'goal' && thread.line === null && (
            <Icon icon={Message01Icon} size="xs" />
          )}
          {thread.line && group === 'working' && <StageBar line={thread.line} />}
          <span className="truncate">
            {draft && <span className="text-subtle-foreground">Draft · </span>}
            {sub.text}
            {sub.time !== undefined && (
              <Tooltip>
                <TooltipTrigger render={<span />}>{ago(sub.time, now)}</TooltipTrigger>
                <TooltipContent>{when(sub.time)}</TooltipContent>
              </Tooltip>
            )}
          </span>
        </span>
      )}
    </>
  )
  const rowClass = cn(
    'flex-col items-stretch gap-0 py-1.75',
    selected && 'bg-selected selection-ring',
    revealed && 'animate-row-flash',
  )

  if (renaming) {
    return (
      <SidebarMenuButton render={<div />} isActive={current} className={rowClass}>
        {body}
      </SidebarMenuButton>
    )
  }
  return (
    <>
      <ContextMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <ContextMenuTrigger
          render={
            <SidebarMenuButton
              isActive={current}
              data-row={thread.id}
              tabIndex={tabStop ? 0 : -1}
              aria-label={`${rowLabel(thread, sub, now)}${selected ? ', selected' : ''}`}
              aria-current={current ? 'page' : undefined}
              draggable
              onDragStart={(event) => startDrag(event, { thread: thread.id })}
              onClick={(event) => clickRow(thread.id, event)}
              // The middle button opens it in a new tab, as a link in a browser does.
              onMouseDown={(event) => {
                if (event.button === MIDDLE_BUTTON) event.preventDefault()
              }}
              onAuxClick={(event) => {
                if (event.button === MIDDLE_BUTTON) openThread(thread.id, 'tab')
              }}
              onKeyDown={(event) => onRowKey(event, thread, group)}
              className={rowClass}
            />
          }
        >
          {body}
        </ContextMenuTrigger>
        <ContextMenuContent>
          <OpenItems thread={thread} onDone={() => setMenuOpen(false)} />
          <ThreadMenuItems thread={thread} group={group} onDone={() => setMenuOpen(false)} />
        </ContextMenuContent>
      </ContextMenu>
      <RowActions thread={thread} group={group} />
    </>
  )
}

function Tile({ project }: { project: Project }) {
  return (
    <Tooltip>
      <TooltipTrigger delay={400} render={<span className="flex" />}>
        <ProjectTile project={project} />
      </TooltipTrigger>
      <TooltipContent>{project.name}</TooltipContent>
    </Tooltip>
  )
}

/** What a screen reader hears: the title, then the line under it. */
function rowLabel(thread: Thread, sub: { text: string; time?: number }, now: number): string {
  const time = sub.time === undefined ? '' : ago(sub.time, now)
  return [oneLine(thread.title), `${sub.text}${time}`].filter(Boolean).join(', ')
}

/**
 * What the row's second line says: why it waits, how far it is, or how it ended. Done rows end
 * with when, which `text` leads into.
 */
function subLine(thread: Thread, group: Group, status: string): { text: string; time?: number } {
  if (thread.kind === 'goal' && thread.state === 'running') return { text: 'Planning' }
  if (group !== 'done') return { text: status || 'Working' }
  return { text: status ? `${status} · ` : '', time: thread.updatedAt }
}

/** Takes only its own width, so a row with nothing to say has no gap on the right. */
interface StatusMarkProps {
  thread: Thread
  unread: boolean
  /** Shown in a card other than the one the user is in. */
  open: boolean
}

function StatusMark({ thread, unread, open }: StatusMarkProps) {
  const hide =
    'group-hover/menu-item:hidden group-has-focus-visible/menu-item:hidden group-has-aria-expanded/menu-item:hidden'
  if (thread.state === 'running') {
    return (
      <span className={cn('flex', hide)}>
        <Icon icon={Loading03Icon} size="xs" className="animate-spin text-subtle-foreground" />
        <span className="sr-only">Running</span>
      </span>
    )
  }
  if (unread) return <Dot label="New since you looked" className={cn('bg-foreground', hide)} />
  if (open) {
    return (
      <span className={cn('flex text-faint', hide)}>
        <Icon icon={SquareIcon} size="xs" />
        <span className="sr-only">Open in a card</span>
      </span>
    )
  }
  if (thread.pinnedAt !== null) {
    return (
      <span className={cn('flex text-faint', hide)}>
        <Icon icon={Pin02Icon} size="xs" />
        <span className="sr-only">Pinned</span>
      </span>
    )
  }
  return null
}

/** A status dot, said in words to screen readers. */
function Dot({ label, className }: { label: string; className: string }) {
  return (
    <span className={cn('size-1.75 flex-none rounded-full', className)}>
      <span className="sr-only">{label}</span>
    </span>
  )
}

/** One short segment per stage: done, the current one, and those to come. */
function StageBar({ line }: { line: Line }) {
  const stages = WORKFLOWS[line.workflow].stages
  const at = stages.indexOf(line.stage)
  return (
    <span aria-hidden className="flex w-10.5 flex-none gap-0.5">
      {stages.map((stage, index) => (
        <span
          key={stage}
          className={cn(
            'h-0.75 flex-1 rounded-full',
            index < at && 'bg-muted-foreground',
            index === at && 'bg-primary',
            index > at && 'bg-selected',
          )}
        />
      ))}
    </span>
  )
}

interface RowActionSpec {
  icon: IconSvgElement
  label: string
  run: () => void
}

/** Pin, Stop or Archive when they apply, and `⋯`; they stand in for the status mark. */
function RowActions({ thread, group }: { thread: Thread; group: Group }) {
  const pinned = thread.pinnedAt !== null
  const [menuOpen, setMenuOpen] = useState(false)
  const actions: RowActionSpec[] = [
    {
      icon: pinned ? PinOffIcon : Pin02Icon,
      label: pinned ? 'Unpin' : 'Pin',
      run: () => togglePin([thread]),
    },
  ]
  if (thread.state === 'running') {
    actions.push({ icon: StopIcon, label: 'Stop', run: () => stop([thread.id]) })
  }
  if (group === 'done') {
    actions.push({ icon: Archive02Icon, label: 'Archive', run: () => void archive([thread.id]) })
  }
  // Laid out from the right: `⋯` at the edge, the others to its left.
  const rightOf = (index: number) => ACTIONS_INSET_PX + (actions.length - index) * (ACTION_PX + 1)

  return (
    <>
      {actions.map((action, index) => (
        <Tooltip key={action.label}>
          <TooltipTrigger
            render={
              <SidebarMenuAction
                showOnHover
                tabIndex={-1}
                aria-label={action.label}
                onClick={action.run}
                style={{ right: rightOf(index) }}
              />
            }
          >
            <Icon icon={action.icon} />
          </TooltipTrigger>
          <TooltipContent>{action.label}</TooltipContent>
        </Tooltip>
      ))}
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <Tooltip>
          <TooltipTrigger
            render={
              <DropdownMenuTrigger
                render={<SidebarMenuAction showOnHover tabIndex={-1} aria-label="More" />}
              />
            }
          >
            <Icon icon={MoreHorizontalIcon} />
          </TooltipTrigger>
          <TooltipContent>More</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end">
          <OpenItems thread={thread} onDone={() => setMenuOpen(false)} />
          <ThreadMenuItems thread={thread} group={group} onDone={() => setMenuOpen(false)} />
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}

/** The keys a focused row answers to; with rows selected, they act on all of them. */
function onRowKey(event: KeyboardEvent, thread: Thread, group: Group): void {
  const { selected } = useSidebarUi.getState()
  const ids = selected.includes(thread.id) ? selected : [thread.id]
  const mod = event.metaKey || event.ctrlKey
  const plain = !mod && !event.altKey && !event.shiftKey
  const threads = useThreads.getState().threads.filter((each) => ids.includes(each.id))

  if (event.key === 'F2' && plain) startRename(thread.id)
  else if (mod && event.key === 'Backspace') askDelete(ids)
  else if (mod && event.key === '.' && thread.state === 'running') stop(ids)
  else if (plain && event.key === 'e' && group === 'done') void archive(ids)
  else if (plain && event.key === 'p') togglePin(threads)
  else if (plain && event.key === 'u' && group === 'done') {
    const seen = useThreads.getState().seen
    setUnread(ids, !threads.some((each) => isUnread(each, seen)))
  } else if (plain && event.key === 'x') toggleSelected(thread.id)
  else if (plain && thread.kind === 'goal' && event.key === 'ArrowLeft') {
    if (!goalFolded(thread.id, group)) toggleGoal(thread.id, group)
  } else if (plain && thread.kind === 'goal' && event.key === 'ArrowRight') {
    if (goalFolded(thread.id, group)) toggleGoal(thread.id, group)
  } else return
  event.preventDefault()
}

/** A goal's tasks under its row, each with its status; one that waits says why. */
function GoalTasks({ goal }: { goal: Thread }) {
  const tasks = useTasks((state) => state.tasks)
  const threads = useThreads((state) => state.threads)
  const current = useSelectedThread()
  const pieces = piecesOf(goal, tasks, threads)
  if (pieces.length === 0) return null

  return (
    <SidebarMenuSub
      aria-label={`Tasks of ${oneLine(goal.title)}`}
      className="mb-1 ml-4.25 border-l-[1.5px] border-border pl-2"
    >
      {pieces.map((piece) => {
        const status = pieceStatus(piece, tasks)
        const thread = piece.thread
        return (
          <SidebarMenuSubItem key={piece.task.id}>
            <SidebarMenuSubButton
              isActive={thread !== undefined && thread.id === current}
              data-row={thread?.id}
              tabIndex={-1}
              aria-current={thread !== undefined && thread.id === current ? 'page' : undefined}
              onClick={() => clickRow(thread?.id ?? goal.id, { metaKey: false, shiftKey: false })}
              className="grid grid-cols-[14px_minmax(0,1fr)] gap-x-2 gap-y-0 py-1.25 text-[12.5px]"
            >
              <span className="flex justify-center">
                <StatusIcon column={status.column} size="xs" />
              </span>
              <span className="truncate leading-4.5">{oneLine(piece.task.title)}</span>
              {status.column === 'needsYou' && thread && (
                <span className="col-start-2 flex h-4 items-center">
                  <NeedBadge need={needOf(thread)} />
                </span>
              )}
            </SidebarMenuSubButton>
          </SidebarMenuSubItem>
        )
      })}
    </SidebarMenuSub>
  )
}
