import type { Task, Thread } from '@ferro/protocol'
import { CheckListIcon, Tick02Icon } from '@hugeicons/core-free-icons'
import { useState } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { openThread, useThreads } from '@/features/threads/store'
import { cn } from '@/lib/utils'

import { type Piece, pieceStatus, piecesOf } from './progress'
import { StatusIcon } from './status-icon'
import { approveGoal, approveTask, discardTask, startTask, useTasks } from './store'

/** A goal's tasks under the Planner's answer: open a started one, or look over a draft. */
export function GoalTasks({ goal }: { goal: Thread }) {
  const tasks = useTasks((state) => state.tasks)
  const threads = useThreads((state) => state.threads)
  const [open, setOpen] = useState<Task['id'] | null>(null)
  const pieces = piecesOf(goal, tasks, threads)
  if (pieces.length === 0) return null
  const drafts = pieces.filter((piece) => piece.task.state === 'draft').length

  return (
    <section aria-label="Tasks" className="mt-1 mb-3 rounded-lg bg-raised px-2 pt-2.5 pb-2">
      <h2 className="flex items-center gap-2 px-1.5 pb-1 text-[12px] text-muted-foreground">
        <Icon icon={CheckListIcon} />
        Tasks · {pieces.length}
      </h2>
      <ul>
        {pieces.map((piece) => (
          <li key={piece.task.id}>
            <PieceRow
              piece={piece}
              tasks={tasks}
              open={open === piece.task.id}
              onToggle={() => setOpen(open === piece.task.id ? null : piece.task.id)}
            />
          </li>
        ))}
      </ul>
      {drafts > 0 && (
        <div className="px-1.5 pt-2">
          <Button size="sm" onClick={() => approveGoal(goal.id)}>
            <Icon icon={Tick02Icon} />
            {drafts === 1 ? 'Approve the draft' : `Approve ${drafts} drafts`}
          </Button>
        </div>
      )}
    </section>
  )
}

function PieceRow({
  piece,
  tasks,
  open,
  onToggle,
}: {
  piece: Piece
  tasks: readonly Task[]
  open: boolean
  onToggle: () => void
}) {
  const { task, thread } = piece
  const status = pieceStatus(piece, tasks)

  return (
    <>
      <button
        type="button"
        aria-expanded={thread ? undefined : open}
        onClick={thread ? () => openThread(thread.id) : onToggle}
        className="grid w-full grid-cols-[14px_1fr_auto] items-center gap-2.5 rounded-md px-1.5 py-2 text-left outline-none hover:bg-hover focus-visible:ring-1 focus-visible:ring-ring"
      >
        <span className="flex justify-center">
          <StatusIcon column={status.column} />
        </span>
        <span className="truncate">{task.title}</span>
        <span
          className={cn(
            'truncate text-[12px] text-muted-foreground',
            status.column === 'needsYou' && 'text-attention',
          )}
        >
          {status.text}
        </span>
      </button>
      {open && !thread && <DraftDetail task={task} tasks={tasks} />}
    </>
  )
}

/** What a task that hasn't started will be asked, and what lets it start. */
function DraftDetail({ task, tasks }: { task: Task; tasks: readonly Task[] }) {
  const waiting = tasks.some((each) => task.blockedBy.includes(each.id) && each.state !== 'started')

  return (
    <div className="mb-2 ml-7 border-l border-border pr-1.5 pl-3.5 text-[13px]">
      <p className="whitespace-pre-wrap text-subtle-foreground">{task.prompt}</p>
      {task.criteria.length > 0 && (
        <>
          <h3 className="mt-2.5 text-[12px] text-muted-foreground">Done when</h3>
          <ul className="mt-1 list-disc pl-4.5 text-subtle-foreground">
            {task.criteria.map((criterion) => (
              <li key={criterion} className="py-0.5">
                {criterion}
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="mt-2.5 flex gap-1.5">
        {task.state === 'draft' && (
          <Button size="sm" variant="secondary" onClick={() => approveTask(task.id)}>
            Approve
          </Button>
        )}
        {!waiting && (
          <Button size="sm" variant="secondary" onClick={() => startTask(task.id)}>
            Start now
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => discardTask(task.id)}>
          Discard
        </Button>
      </div>
    </div>
  )
}
