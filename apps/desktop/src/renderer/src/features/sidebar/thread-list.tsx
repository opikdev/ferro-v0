import type { Task, Thread } from '@ferro/protocol'
import { ArrowDown01Icon, CheckListIcon, Loading03Icon } from '@hugeicons/core-free-icons'
import { type ReactNode, useState } from 'react'

import { Icon } from '@/components/icon'
import {
  goalSummary,
  type Piece,
  pieceStatus,
  piecesOf,
  type Status,
} from '@/features/tasks/progress'
import { StatusIcon } from '@/features/tasks/status-icon'
import { useTasks } from '@/features/tasks/store'
import { ago } from '@/features/threads/ago'
import { type Group, GROUPS, groupOf, grouped } from '@/features/threads/groups'
import { ProjectTile } from '@/features/threads/project-tile'
import { openThread, projectOf, useThreads } from '@/features/threads/store'
import { cn } from '@/lib/utils'

/** Threads by what they need from the user; finished ones start folded away. A goal's tasks sit
 * under it. */
export function ThreadList() {
  const threads = useThreads((state) => state.threads)
  const tasks = useTasks((state) => state.tasks)
  const [folded, setFolded] = useState<Record<Group, boolean>>({
    needsYou: false,
    working: false,
    done: false,
  })

  if (threads.length === 0) {
    return (
      <div className="px-2 pt-2">
        <p className="text-subtle-foreground">No threads yet</p>
        <p className="text-muted-foreground">Start one with New thread, ⌘N.</p>
      </div>
    )
  }

  const groups = grouped(
    threads.filter((thread) => thread.goal === null),
    (thread) =>
      thread.kind === 'goal' ? goalGroup(thread, tasks, threads) : groupOf(thread.state),
  )
  return GROUPS.filter(({ id }) => groups[id].length > 0).map(({ id, label }) => (
    <section key={id} aria-label={label} className="mt-2.5 first:mt-0">
      <button
        type="button"
        aria-expanded={!folded[id]}
        onClick={() => setFolded({ ...folded, [id]: !folded[id] })}
        className="flex h-6.5 w-full items-center gap-1.5 px-2 text-[12px] text-muted-foreground outline-none hover:text-subtle-foreground focus-visible:text-subtle-foreground"
      >
        {label}
        <span className="rounded-full bg-raised px-1.5 text-[11px] leading-4.25 text-subtle-foreground tabular-nums">
          {groups[id].length}
        </span>
        <Icon
          icon={ArrowDown01Icon}
          className={cn('ml-auto transition-transform duration-200', folded[id] && '-rotate-90')}
        />
      </button>
      {!folded[id] &&
        groups[id].map((thread) =>
          thread.kind === 'goal' ? (
            <GoalRow key={thread.id} goal={thread} />
          ) : (
            <ThreadRow key={thread.id} thread={thread} />
          ),
        )}
    </section>
  ))
}

/** A goal waits on the user while it or a task does, and is done once every task is. */
function goalGroup(goal: Thread, tasks: readonly Task[], threads: readonly Thread[]): Group {
  if (goal.state !== 'idle') return groupOf(goal.state)
  switch (goalSummary(piecesOf(goal, tasks, threads), tasks).column) {
    case 'needsYou':
      return 'needsYou'
    case 'drafts':
    case 'working':
      return 'working'
    case 'done':
      return 'done'
  }
}

function ThreadRow({ thread }: { thread: Thread }) {
  const attention = thread.state === 'needsYou' || thread.state === 'failed'

  return (
    <Row thread={thread} attention={attention}>
      {threadText(thread)}
    </Row>
  )
}

/** A goal, with its tasks listed under it while it or one of them is open. */
function GoalRow({ goal }: { goal: Thread }) {
  const tasks = useTasks((state) => state.tasks)
  const threads = useThreads((state) => state.threads)
  const current = useThreads((state) => (state.composing ? null : state.current))
  const pieces = piecesOf(goal, tasks, threads)
  const summary = goalSummary(pieces, tasks)
  const open = current === goal.id || pieces.some((piece) => piece.thread?.id === current)

  return (
    <>
      <Row thread={goal} attention={summary.column === 'needsYou' || goal.state === 'failed'}>
        <span className="inline-flex items-center gap-1.5">
          <Icon icon={CheckListIcon} />
          {goal.state === 'running' ? 'Planning' : summary.text}
        </span>
      </Row>
      {open && pieces.length > 0 && (
        <ul
          aria-label={`Tasks of ${goal.title}`}
          className="mb-1 ml-4.25 border-l border-border pl-1.5"
        >
          {pieces.map((piece) => (
            <li key={piece.task.id}>
              <PieceRow
                piece={piece}
                status={pieceStatus(piece, tasks)}
                current={piece.thread !== undefined && piece.thread.id === current}
                goal={goal}
              />
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

function PieceRow({
  piece,
  status,
  current,
  goal,
}: {
  piece: Piece
  status: Status
  current: boolean
  goal: Thread
}) {
  return (
    <button
      type="button"
      aria-current={current ? 'page' : undefined}
      onClick={() => openThread(piece.thread?.id ?? goal.id)}
      className={cn(
        'grid w-full grid-cols-[14px_1fr] items-center gap-x-2 rounded-md px-2 py-1.25 text-left text-[13px] text-subtle-foreground outline-none hover:bg-hover hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring',
        current && 'bg-selected text-foreground hover:bg-selected',
      )}
    >
      <span className="flex justify-center">
        <StatusIcon column={status.column} />
      </span>
      <span className="truncate leading-4.5">{piece.task.title}</span>
      {status.column === 'needsYou' && (
        <span className="col-start-2 truncate text-[12px] leading-4 text-attention">
          {status.text}
        </span>
      )}
    </button>
  )
}

function Row({
  thread,
  attention,
  children,
}: {
  thread: Thread
  attention: boolean
  children: ReactNode
}) {
  const project = useThreads((state) => projectOf(state.projects, thread.project))
  const current = useThreads((state) => !state.composing && state.current === thread.id)
  const unseen = useThreads((state) => thread.updatedAt > (state.seen[thread.id] ?? 0))

  return (
    <button
      type="button"
      aria-current={current ? 'page' : undefined}
      onClick={() => openThread(thread.id)}
      className={cn(
        'grid w-full grid-cols-[18px_1fr_auto] items-start gap-x-2 rounded-md px-2 py-1.75 text-left text-foreground outline-none hover:bg-hover focus-visible:ring-1 focus-visible:ring-ring',
        current && 'bg-selected hover:bg-selected',
      )}
    >
      {project ? <ProjectTile project={project} /> : <span />}
      <span className="truncate leading-4.5">{thread.title}</span>
      <span className="flex self-center">
        {attention && <span className="size-1.75 rounded-full bg-attention" />}
        {!attention && thread.state === 'running' && (
          <Icon icon={Loading03Icon} className="animate-spin text-subtle-foreground" />
        )}
        {!attention && thread.state === 'idle' && unseen && !current && (
          <span
            aria-label="New since you looked"
            className="size-1.75 rounded-full bg-foreground"
          />
        )}
      </span>
      <span
        className={cn(
          'col-start-2 col-end-4 mt-px truncate text-[12px] leading-4',
          attention ? 'text-attention' : 'text-muted-foreground',
        )}
      >
        {children}
      </span>
    </button>
  )
}

function threadText(thread: Thread): string {
  switch (thread.state) {
    case 'needsYou':
      return 'Waiting for you'
    case 'failed':
      return 'Stopped with an error'
    case 'running':
      return 'Working'
    case 'idle':
      return `Finished · ${ago(thread.updatedAt, Date.now())}`
  }
}
