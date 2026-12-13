import type { Task, TaskId } from '@ferro/protocol'

import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'

import { type Entry, type Group, GROUPS } from './entries'
import { dragTask, useDropTarget } from './task-drag'
import { DelegateIcon, GroupIcon, Handle, PriorityIcon, TaskChips } from './task-marks'

interface ColumnsProps {
  entries: readonly Entry[]
  tasks: readonly Task[]
  onOpen: (task: TaskId) => void
}

/** Columns that are always there, so a drag has somewhere to land; the rest show when used. */
const ALWAYS: ReadonlySet<Group> = new Set(['todo', 'inProgress', 'inReview', 'done'])

/** The List's groups side by side. Dragging reorders, or moves a task the user may move. */
export function TaskColumns({ entries, tasks, onOpen }: ColumnsProps) {
  const shown = GROUPS.filter(
    ({ id }) => ALWAYS.has(id) || entries.some((entry) => entry.group === id),
  )
  return (
    <div className="grid min-h-0 flex-1 auto-cols-[minmax(220px,1fr)] grid-flow-col gap-1.5 overflow-auto px-1.5 pb-1.5">
      {shown.map(({ id, label }) => (
        <Column key={id} group={id} label={label} entries={entries} tasks={tasks} onOpen={onOpen} />
      ))}
    </div>
  )
}

function Column({
  group,
  label,
  entries,
  tasks,
  onOpen,
}: ColumnsProps & { group: Group; label: string }) {
  const inColumn = entries.filter((entry) => entry.group === group)
  const drop = useDropTarget(entries, group, null)

  return (
    <section
      aria-label={label}
      {...drop.handlers}
      className={cn(
        'flex min-h-50 flex-col gap-1.5 overflow-y-auto rounded-xl bg-background/60 p-2',
        drop.over && 'outline-2 -outline-offset-2 outline-primary/40',
      )}
    >
      <h2 className="flex items-center gap-2 px-1 pt-1 pb-0.5 text-[12.5px] text-subtle-foreground">
        <GroupIcon group={group} />
        {label}
        <span className="text-muted-foreground tabular-nums">{inColumn.length}</span>
      </h2>
      {inColumn.map((entry) => (
        <TaskCard
          key={entry.task.id}
          entry={entry}
          entries={entries}
          tasks={tasks}
          onOpen={onOpen}
        />
      ))}
    </section>
  )
}

function TaskCard({
  entry,
  entries,
  tasks,
  onOpen,
}: {
  entry: Entry
  entries: readonly Entry[]
  tasks: readonly Task[]
  onOpen: (task: TaskId) => void
}) {
  const { task, group } = entry
  const drop = useDropTarget(entries, group, task.id)

  return (
    <Card
      {...dragTask(entry)}
      {...drop.handlers}
      data-mine={entry.mine || undefined}
      className={cn(
        'relative gap-2 overflow-visible rounded-lg bg-raised p-2.5 text-[13px] shadow-none hover:bg-hover',
        entry.mine && 'bg-selected ring-1 ring-foreground/14',
        drop.over &&
          'before:absolute before:inset-x-1 before:-top-1 before:h-0.5 before:rounded-full before:bg-primary',
      )}
    >
      <span className="flex items-center gap-2">
        <PriorityIcon priority={task.priority} />
        <Handle task={task} className="flex-1" />
        <DelegateIcon task={task} />
      </span>
      <Button
        variant="link"
        onClick={() => onOpen(task.id)}
        className="h-auto justify-start p-0 text-left font-normal whitespace-normal text-foreground after:absolute after:inset-0"
      >
        <span className="line-clamp-2 leading-4.5">{task.title}</span>
      </Button>
      <span className="relative flex min-w-0 flex-wrap">
        <TaskChips entry={entry} tasks={tasks} />
      </span>
    </Card>
  )
}
