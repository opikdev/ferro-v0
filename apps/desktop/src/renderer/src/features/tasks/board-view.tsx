import type { Task, Thread } from '@ferro/protocol'
import { CheckListIcon, KanbanIcon } from '@hugeicons/core-free-icons'

import { Icon } from '@/components/icon'
import { ProjectTile } from '@/features/threads/project-tile'
import { openThread, projectOf, useThreads } from '@/features/threads/store'
import { cn } from '@/lib/utils'

import { type Column, COLUMNS, pieceStatus, piecesOf, type Status, threadStatus } from './progress'
import { StatusIcon } from './status-icon'
import { approveGoal, useTasks } from './store'

interface Card {
  key: string
  title: string
  status: Status
  project: Thread['project']
  open: () => void
}

/** A Board card's body: the work of the thread's goal, or else of its project, by column. */
export function BoardView({ thread }: { thread: Thread }) {
  const threads = useThreads((state) => state.threads)
  const projects = useThreads((state) => state.projects)
  const tasks = useTasks((state) => state.tasks)
  const goal = thread.kind === 'goal' ? thread : threads.find((each) => each.id === thread.goal)
  const cards = goal ? goalCards(goal, tasks, threads) : projectCards(thread, tasks, threads)
  const drafts = goal
    ? tasks.filter((task) => task.goal === goal.id && task.state === 'draft').length
    : 0
  const scope = goal ? goal.title : (projectOf(projects, thread.project)?.name ?? '')

  return (
    <div role="tabpanel" className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-none items-center gap-2 px-2.5 pt-1 pb-2">
        <span className="inline-flex h-6 max-w-[70%] items-center gap-1.5 rounded-full bg-raised px-2.25 text-[12px] text-subtle-foreground">
          <Icon icon={goal ? CheckListIcon : KanbanIcon} />
          <span className="truncate">{scope}</span>
        </span>
      </div>
      <div className="grid min-h-0 flex-1 auto-cols-[minmax(180px,1fr)] grid-flow-col gap-2 overflow-auto px-2.5 pb-2.5">
        {COLUMNS.map(({ id, label }) => {
          const inColumn = cards.filter((card) => card.status.column === id)
          return (
            <section
              key={id}
              aria-label={label}
              className="flex min-h-50 flex-col gap-1.5 rounded-lg bg-background/60 p-2"
            >
              <h2 className="flex items-center gap-1.5 px-1 pt-1 pb-0.5 text-[12.5px] text-subtle-foreground">
                {label}
                <span className="text-muted-foreground tabular-nums">{inColumn.length}</span>
                {id === 'drafts' && goal && drafts > 0 && (
                  <button
                    type="button"
                    onClick={() => approveGoal(goal.id)}
                    className="ml-auto rounded px-1 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    Approve {drafts}
                  </button>
                )}
              </h2>
              {inColumn.map((card) => (
                <BoardCard key={card.key} card={card} column={id} />
              ))}
            </section>
          )
        })}
      </div>
    </div>
  )
}

function BoardCard({ card, column }: { card: Card; column: Column }) {
  const project = useThreads((state) => projectOf(state.projects, card.project))

  return (
    <button
      type="button"
      onClick={card.open}
      className="flex w-full flex-col gap-2 rounded-lg bg-raised p-2.5 text-left outline-none hover:bg-hover focus-visible:ring-1 focus-visible:ring-ring"
    >
      <span className="line-clamp-2 leading-4.5">{card.title}</span>
      <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-muted-foreground">
        {project && <ProjectTile project={project} small />}
        <span className={cn('min-w-0 flex-1 truncate', column === 'needsYou' && 'text-attention')}>
          {card.status.text}
        </span>
        <StatusIcon column={column} />
      </span>
    </button>
  )
}

function goalCards(goal: Thread, tasks: readonly Task[], threads: readonly Thread[]): Card[] {
  return piecesOf(goal, tasks, threads).map((piece) => {
    const { thread } = piece
    return {
      key: piece.task.id,
      title: piece.task.title,
      status: pieceStatus(piece, tasks),
      project: piece.task.project,
      open: () => openThread(thread?.id ?? goal.id),
    }
  })
}

/** The project's threads, and its goals' tasks that haven't started. */
function projectCards(at: Thread, tasks: readonly Task[], threads: readonly Thread[]): Card[] {
  const waiting = tasks
    .filter((task) => task.project === at.project && task.state !== 'started')
    .map((task) => ({
      key: task.id,
      title: task.title,
      status: pieceStatus({ task, thread: undefined }, tasks),
      project: task.project,
      open: () => openThread(task.goal),
    }))
  const working = threads
    .filter((thread) => thread.project === at.project && thread.kind === 'task')
    .toSorted((a, b) => b.updatedAt - a.updatedAt)
    .map((thread) => ({
      key: thread.id,
      title: thread.title,
      status: threadStatus(thread),
      project: thread.project,
      open: () => openThread(thread.id),
    }))
  return [...waiting, ...working]
}
