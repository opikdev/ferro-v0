import type { Project, Thread } from '@ferro/protocol'
import { GitBranchIcon, MoreHorizontalIcon } from '@hugeicons/core-free-icons'
import { type DragEvent, type ReactNode, useEffect, useRef, useState } from 'react'

import { Icon } from '@/components/icon'
import { Badge } from '@/components/ui/badge'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { AgentTile } from '@/features/agents/agent-tile'
import { useRoster } from '@/features/agents/store'
import { AGENT_ROLE, PLANNER_ROLE } from '@/features/providers/names'
import { groupOf } from '@/features/sidebar/order'
import { ThreadMenuItems } from '@/features/sidebar/thread-menu'
import { GoalChip } from '@/features/tasks/goal-chip'
import { NeedBadge } from '@/features/tasks/need-badge'
import { needOf, threadStatus } from '@/features/tasks/progress'
import { StatusIcon } from '@/features/tasks/status-icon'
import { useTasks } from '@/features/tasks/store'

import { renameThread } from './manage'
import { ProjectTile } from './project-tile'
import { takeRenameRequest, useRenameRequest } from './rename-request'
import { newThread, openThread, projectOf, useThreads } from './store'
import { conversationText, type Transcript } from './transcript'

/** How long a copy button says "Copied". */
const COPIED_MS = 1200
/** How long a copy item says "Copied" before the menu closes, as in the sidebar's menu. */
const MENU_COPIED_MS = 700
/** ferrod's limit; typing simply stops there. */
const MAX_TITLE_CHARS = 120

/**
 * The thread's name, where it lives, its state and branch on the left; `tools`, its `⋯` menu
 * (with `menu` added) and `after` on the right. Drawn in the column header, which holds them.
 */
export function ThreadHeader({
  thread,
  tools,
  menu,
  after,
  onTitleDrag,
}: {
  thread: Thread
  tools?: ReactNode
  menu?: ReactNode
  after?: ReactNode
  /** Dragging the title moves the thread's card, where there's somewhere to move it. */
  onTitleDrag?: ((event: DragEvent<HTMLElement>) => void) | undefined
}) {
  const [renaming, setRenaming] = useState(false)
  const project = useThreads((state) => projectOf(state.projects, thread.project))
  const transcript = useThreads((state) => state.transcripts[thread.id])
  const goal = useThreads((state) => state.threads.find((each) => each.id === thread.goal))
  const asked = useRenameRequest((state) => state.thread === thread.id)
  const agent = thread.kind === 'goal' ? PLANNER_ROLE : AGENT_ROLE
  if (asked && !renaming) setRenaming(true)
  useEffect(() => {
    if (asked) takeRenameRequest()
  }, [asked])

  return (
    <>
      <div className="flex min-w-0 shrink items-center gap-2 no-drag-region">
        <div className="flex min-w-0 shrink items-center gap-1.5">
          {(project || goal) && <Crumbs project={project} goal={goal} />}
          {renaming ? (
            <TitleField thread={thread} onDone={() => setRenaming(false)} />
          ) : (
            <h1 className="min-w-0 flex-1 text-[13.5px] leading-5.5 font-medium tracking-[-0.01em]">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      draggable={onTitleDrag !== undefined}
                      onDragStart={onTitleDrag}
                      onDoubleClick={() => setRenaming(true)}
                      className="h-auto max-w-full justify-start rounded-xs p-0 text-left font-[inherit] text-[length:inherit] tracking-[inherit] text-inherit outline-none hover:bg-transparent hover:text-inherit focus-visible:ring-2 focus-visible:ring-ring/50"
                    />
                  }
                >
                  <span className="truncate">{thread.title}</span>
                </TooltipTrigger>
                <TooltipContent>
                  {onTitleDrag
                    ? 'Double-click to rename, drag to move the card'
                    : 'Double-click to rename'}
                </TooltipContent>
              </Tooltip>
            </h1>
          )}
        </div>
        <StateChip thread={thread} />
        {thread.agent && <NamedAgentChip thread={thread} name={thread.agent} />}
      </div>
      {/* The gap is the window's to drag. */}
      <span className="min-w-3 flex-1 self-stretch" />
      {/* Where the work happens, apart from what the thread is. */}
      <div className="flex min-w-0 shrink-[2] items-center no-drag-region">
        {thread.kind === 'goal' ? (
          <GoalChip goal={thread} />
        ) : (
          project?.defaultBranch !== null && <BranchChip thread={thread} />
        )}
      </div>
      <div className="flex flex-none items-center gap-0.5 no-drag-region">
        {tools}
        {/* Like the card's own buttons, it shows while the pointer is over the card. */}
        <span className="flex opacity-0 transition-opacity duration-120 group-hover/card:opacity-100 group-hover/header:opacity-100 group-has-focus-visible/card:opacity-100 focus-within:opacity-100 has-aria-expanded:opacity-100">
          <MoreMenu
            thread={thread}
            transcript={transcript}
            agent={agent}
            menu={menu}
            onRename={() => setRenaming(true)}
          />
        </span>
        {after}
      </div>
    </>
  )
}

/** What the thread is doing, in the sidebar's words and colours; nothing once it's simply done. */
function StateChip({ thread }: { thread: Thread }) {
  const status = threadStatus(thread)
  if (status.column === 'needsYou') return <NeedBadge need={needOf(thread)} />
  if (!status.text) return null
  return (
    <Badge
      variant="ghost"
      className="h-auto gap-1 rounded-none px-0 text-muted-foreground hover:bg-transparent [&>svg]:size-3!"
    >
      {status.column === 'working' && <StatusIcon column="working" size="xs" />}
      {status.text}
    </Badge>
  )
}

const CRUMB_CLASS =
  'h-auto min-w-0 gap-1.5 rounded-xs p-0 text-[13px] font-normal text-muted-foreground hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50'

/** Where the thread sits: its project, which starts a new thread there, and its goal, if any. */
function Crumbs({ project, goal }: { project: Project | undefined; goal: Thread | undefined }) {
  return (
    <Breadcrumb aria-label="Where this thread is" className="flex-none">
      <BreadcrumbList className="flex-nowrap gap-1.5 text-[13px]">
        {project && (
          <BreadcrumbItem className="max-w-36 min-w-0 gap-0">
            <Tooltip>
              <TooltipTrigger
                render={
                  <BreadcrumbLink
                    render={
                      <Button
                        variant="link"
                        aria-label={`New thread in ${project.name}`}
                        onClick={() => newThread(project.id)}
                        className={CRUMB_CLASS}
                      />
                    }
                  />
                }
              >
                <ProjectTile project={project} small />
                <span className="truncate">{project.name}</span>
              </TooltipTrigger>
              <TooltipContent>New thread in {project.name}</TooltipContent>
            </Tooltip>
          </BreadcrumbItem>
        )}
        {project && goal && <CrumbSeparator />}
        {goal && (
          <BreadcrumbItem className="max-w-44 min-w-0 gap-0">
            <BreadcrumbLink
              render={
                <Button
                  variant="link"
                  onClick={() => openThread(goal.id)}
                  className={CRUMB_CLASS}
                />
              }
            >
              <span className="truncate">{goal.title}</span>
            </BreadcrumbLink>
          </BreadcrumbItem>
        )}
        <CrumbSeparator />
      </BreadcrumbList>
    </Breadcrumb>
  )
}

function CrumbSeparator() {
  return <BreadcrumbSeparator className="text-faint">/</BreadcrumbSeparator>
}

/** In the title's place and type, so nothing moves; Enter or leaving saves, Esc doesn't. */
function TitleField({ thread, onDone }: { thread: Thread; onDone: () => void }) {
  const [title, setTitle] = useState(thread.title)
  // Esc ends the rename too; the blur that follows mustn't save it.
  const ended = useRef(false)
  const end = (save: boolean) => {
    if (ended.current) return
    ended.current = true
    onDone()
    if (save) void renameThread(thread.id, title)
  }
  return (
    <Input
      // oxlint-disable-next-line jsx-a11y/no-autofocus -- renaming starts on the user's request
      autoFocus
      aria-label="Rename thread"
      value={title}
      maxLength={MAX_TITLE_CHARS}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setTitle(event.currentTarget.value)}
      onBlur={() => end(true)}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Enter') {
          event.preventDefault()
          end(true)
        } else if (event.key === 'Escape') {
          event.preventDefault()
          end(false)
        }
      }}
      className="-mx-1 h-5.5 flex-1 rounded-xs border-ring px-0.75 py-0 text-[14px] leading-5.5 font-medium tracking-[-0.01em]"
    />
  )
}

/** Shows `copied` for a moment after `copy` succeeds. */
function useCopied(): [boolean, (text: string) => void] {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), COPIED_MS)
    return () => clearTimeout(timer)
  }, [copied])
  return [copied, (text) => void window.ferro.copyText(text).then(() => setCopied(true))]
}

/** The named agent whose instructions the thread's agent follows. */
function NamedAgentChip({ thread, name }: { thread: Thread; name: string }) {
  const found = useRoster(thread.project).find((each) => each.name === name)
  return (
    <Tooltip>
      <TooltipTrigger render={<Badge className="max-w-[30%] pr-2.25 pl-1" />}>
        <AgentTile agent={found ?? { name, color: null }} small />
        <span className="hidden truncate @lg:inline">{name}</span>
      </TooltipTrigger>
      <TooltipContent>
        {!found
          ? `${name} is gone; its next session can't start`
          : found.description
            ? `${name}: ${found.description}`
            : name}
      </TooltipContent>
    </Tooltip>
  )
}

function BranchChip({ thread }: { thread: Thread }) {
  const [copied, copy] = useCopied()
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="secondary"
            aria-label={`Copy branch name ${thread.worktree.branch}`}
            onClick={() => copy(thread.worktree.branch)}
            className="h-6 max-w-64 min-w-0 rounded-full bg-raised px-2.25 font-mono text-[12px] font-normal tracking-normal text-subtle-foreground outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring/50"
          />
        }
      >
        <Icon icon={GitBranchIcon} />
        {/* In a narrow pane the title needs the room; the tooltip still names the branch. */}
        <span className="hidden truncate @lg:inline">{thread.worktree.branch}</span>
      </TooltipTrigger>
      <TooltipContent>{copied ? 'Copied' : `Copy ${thread.worktree.branch}`}</TooltipContent>
    </Tooltip>
  )
}

function MoreMenu({
  thread,
  transcript,
  agent,
  menu,
  onRename,
}: {
  thread: Thread
  transcript: Transcript | undefined
  agent: string
  menu: ReactNode
  onRename: () => void
}) {
  const [open, setOpen] = useState(false)
  const tasks = useTasks((state) => state.tasks)
  const threads = useThreads((state) => state.threads)
  const [copied, copy] = useCopied()
  const conversation = transcript && transcript.turns.length > 0 ? transcript : null
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="More"
                  className="size-7 text-faint hover:text-foreground aria-expanded:text-foreground"
                />
              }
            />
          }
        >
          <Icon icon={MoreHorizontalIcon} />
        </TooltipTrigger>
        <TooltipContent>More</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end">
        {conversation && (
          <DropdownMenuItem
            closeOnClick={false}
            onClick={() => {
              copy(conversationText(conversation, agent))
              setTimeout(() => setOpen(false), MENU_COPIED_MS)
            }}
          >
            {copied ? 'Copied' : 'Copy conversation'}
          </DropdownMenuItem>
        )}
        <ThreadMenuItems
          thread={thread}
          group={groupOf(thread, tasks, threads)}
          onDone={() => setOpen(false)}
          onRename={onRename}
        />
        {menu}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
