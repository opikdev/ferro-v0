import type { Priority, Task } from '@ferro/protocol'
import {
  AlertSquareIcon,
  BotIcon,
  CancelCircleIcon,
  CircleDashedIcon,
  CircleDotIcon,
  CircleIcon,
  HierarchyIcon,
  Loading03Icon,
  MoreHorizontalIcon,
  SignalHighIcon,
  SignalLowIcon,
  SignalMediumIcon,
  Tick02Icon,
  UserIcon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'

import { Icon } from '@/components/icon'
import { AgentTile } from '@/features/agents/agent-tile'
import { useRoster } from '@/features/agents/named'
import { StageBar } from '@/features/line/stage-bar'
import { useThreads } from '@/features/threads/store'
import { cn } from '@/lib/utils'

import { type Entry, type Group, handleOf, progressOf } from './board'
import { NeedBadge } from './need-badge'
import { blockerOf, needOf } from './progress'

const PRIORITY_ICONS: Record<Priority, IconSvgElement> = {
  urgent: AlertSquareIcon,
  high: SignalHighIcon,
  medium: SignalMediumIcon,
  low: SignalLowIcon,
  none: MoreHorizontalIcon,
}

export function PriorityIcon({ priority }: { priority: Priority }) {
  return (
    <Icon
      icon={PRIORITY_ICONS[priority]}
      className={cn(
        priority === 'urgent' ? 'text-attention' : 'text-muted-foreground',
        priority === 'none' && 'text-faint',
      )}
    />
  )
}

/** A group's mark, in the sidebar's language where they share a meaning. */
export function GroupIcon({ group }: { group: Group }) {
  switch (group) {
    case 'needsYou':
      return <span aria-hidden className="mx-0.75 size-1.75 flex-none rounded-full bg-attention" />
    case 'triage':
      return <Icon icon={CircleDashedIcon} className="text-attention" />
    case 'backlog':
      return <Icon icon={CircleDashedIcon} className="text-faint" />
    case 'todo':
      return <Icon icon={CircleIcon} className="text-muted-foreground" />
    case 'inProgress':
      return <Icon icon={Loading03Icon} className="animate-spin text-subtle-foreground" />
    case 'inReview':
      return <Icon icon={CircleDotIcon} className="text-review" />
    case 'done':
      return <Icon icon={Tick02Icon} className="text-merged" />
    case 'canceled':
      return <Icon icon={CancelCircleIcon} className="text-faint" />
  }
}

export function DelegateIcon({ task }: { task: Task }) {
  const you = task.delegate === 'you'
  const roster = useRoster(task.project)
  if (!you && task.agent) {
    const found = roster.find((each) => each.name === task.agent)
    return (
      <span title={found ? task.agent : `${task.agent} (missing)`} className="flex">
        <AgentTile agent={found ?? { name: task.agent, color: null }} small />
      </span>
    )
  }
  return (
    <span title={you ? 'Yours' : 'An agent does it'} className="flex">
      <Icon icon={you ? UserIcon : BotIcon} className="text-muted-foreground" />
    </span>
  )
}

export function Handle({ task, className }: { task: Task; className?: string }) {
  const project = useThreads((state) => state.projects.find((each) => each.id === task.project))
  return (
    <span className={cn('text-[12px] text-muted-foreground tabular-nums', className)}>
      {handleOf(task, project)}
    </span>
  )
}

const CHIP =
  'inline-flex h-5 max-w-40 items-center gap-1 rounded-full bg-hover px-1.75 text-[11.5px]'

/**
 * What a row says beside its title: what it needs, waits for or is part of, and how far its
 * thread has come. Only what applies shows.
 */
export function TaskChips({ entry, tasks }: { entry: Entry; tasks: readonly Task[] }) {
  const { task, thread, group } = entry
  const project = useThreads((state) => state.projects.find((each) => each.id === task.project))
  const parent = tasks.find((each) => each.id === task.parent)
  // What an agent filed waits in Triage; saying where it came from helps the user decide.
  const filedFrom =
    task.madeBy === 'agent' && task.status === 'triage'
      ? (tasks.find((each) => each.id === task.source) ?? null)
      : undefined
  const blocker =
    task.status === 'todo' || task.status === 'backlog' ? blockerOf(task, tasks) : undefined
  const progress = progressOf(task, tasks)
  const pr = thread?.line?.pr

  return (
    <span className="flex min-w-0 flex-none items-center gap-1.5 text-muted-foreground">
      {group === 'needsYou' && thread && <NeedBadge need={needOf(thread)} />}
      {filedFrom !== undefined && (
        <span className={cn(CHIP, 'text-subtle-foreground')}>
          {filedFrom ? `From ${handleOf(filedFrom, project)}` : 'From an agent'}
        </span>
      )}
      {blocker && (
        <span className={cn(CHIP, 'text-subtle-foreground')}>
          Waits for {handleOf(blocker, project)}
        </span>
      )}
      {parent && <span className={cn(CHIP, 'truncate')}>{parent.title}</span>}
      {progress.total > 0 && (
        <span className={cn(CHIP, 'tabular-nums')}>
          <Icon icon={HierarchyIcon} size="xs" />
          {progress.done}/{progress.total}
        </span>
      )}
      {pr && <span className="text-[12px] tabular-nums">#{pr.number}</span>}
      {thread?.line && (group === 'inProgress' || group === 'inReview') && (
        <StageBar line={thread.line} />
      )}
    </span>
  )
}
