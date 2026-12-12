import type { Task, Thread } from '@ferro/protocol'
import { CheckListIcon, Tick02Icon } from '@hugeicons/core-free-icons'
import { useState } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Item, ItemGroup } from '@/components/ui/item'
import { AgentTile } from '@/features/agents/agent-tile'
import { useRoster } from '@/features/agents/store'
import { openThread, useThreads } from '@/features/threads/store'
import { cn } from '@/lib/utils'

import { blockerOf, type Piece, pieceStatus, piecesOf } from './progress'
import { StatusIcon } from './status-icon'
import { approveGoal, approveTask, discardTask, startTask, useTasks } from './store'

/** A goal's tasks under the Planner's answer: open a started one, or look over a draft. */
export function GoalTasks({ goal }: { goal: Thread }) {
  const tasks = useTasks((state) => state.tasks)
  const threads = useThreads((state) => state.threads)
  const [open, setOpen] = useState<Task['id'] | null>(null)
  const pieces = piecesOf(goal, tasks, threads)
  if (pieces.length === 0) return null
  const drafts = pieces.filter((piece) => piece.task.status === 'triage').length

  return (
    <Card
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- The kit Card is a div.
      role="region"
      aria-label="Tasks"
      className="mt-1 mb-3 gap-0 bg-raised px-2 pt-2.5 pb-2 text-[13px] shadow-none"
    >
      <h2 className="flex items-center gap-2 px-1.5 pb-1 text-[12px] text-muted-foreground">
        <Icon icon={CheckListIcon} />
        Tasks · {pieces.length}
      </h2>
      <ItemGroup className="gap-0">
        {pieces.map((piece) => (
          <li key={piece.task.id} className="list-none">
            <PieceRow
              piece={piece}
              tasks={tasks}
              open={open === piece.task.id}
              onToggle={() => setOpen(open === piece.task.id ? null : piece.task.id)}
            />
          </li>
        ))}
      </ItemGroup>
      {drafts > 0 && (
        <div className="flex justify-end px-1.5 pt-2">
          <Button onClick={() => approveGoal(goal.id)}>
            <Icon icon={Tick02Icon} />
            {drafts === 1 ? 'Approve the draft' : `Approve ${drafts} drafts`}
          </Button>
        </div>
      )}
    </Card>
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
  const agent = useRoster(task.project).find((each) => each.name === task.agent)

  return (
    <>
      <Item
        // oxlint-disable-next-line jsx-a11y/control-has-associated-label -- The kit part renders the content into this button.
        render={<button type="button" />}
        aria-expanded={thread ? undefined : open}
        onClick={thread ? () => openThread(thread.id) : onToggle}
        className="grid grid-cols-[14px_1fr_auto_auto] flex-nowrap gap-2.5 rounded-md border-0 px-1.5 py-2 text-left text-[13px] hover:bg-hover"
      >
        <span className="flex justify-center">
          <StatusIcon column={status.column} />
        </span>
        <span className="truncate">{task.title}</span>
        {task.agent ? (
          <span className="flex items-center gap-1.5 text-[12px] text-subtle-foreground">
            <AgentTile agent={agent ?? { name: task.agent, color: null }} small />
            {agent ? task.agent : `${task.agent} (missing)`}
          </span>
        ) : (
          <span />
        )}
        <span
          className={cn(
            'truncate text-[12px] text-muted-foreground',
            status.column === 'needsYou' && 'text-attention',
          )}
        >
          {status.text}
        </span>
      </Item>
      {open && !thread && <DraftDetail task={task} tasks={tasks} />}
    </>
  )
}

/** What a task that hasn't started will be asked, and what lets it start. */
function DraftDetail({ task, tasks }: { task: Task; tasks: readonly Task[] }) {
  const waiting = blockerOf(task, tasks) !== undefined

  return (
    <div className="mb-2 ml-7 border-l border-border pr-1.5 pl-3.5 text-[13px]">
      <p className="whitespace-pre-wrap text-subtle-foreground">{task.description}</p>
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
      <div className="mt-2.5 flex justify-end gap-1.5">
        <Button variant="ghost" onClick={() => discardTask(task.id)}>
          Discard
        </Button>
        {!waiting && (
          <Button variant="secondary" onClick={() => startTask(task.id)}>
            Start now
          </Button>
        )}
        {task.status === 'triage' && (
          <Button variant="secondary" onClick={() => approveTask(task.id)}>
            Approve
          </Button>
        )}
      </div>
    </div>
  )
}
