import type { Task, TaskId } from '@ferro/protocol'
import { ArrowDown01Icon, ArrowRight01Icon } from '@hugeicons/core-free-icons'
import { type KeyboardEvent, useState } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Item, ItemGroup } from '@/components/ui/item'
import { cn } from '@/lib/utils'

import { type Entry, FOLDED, type Group, GROUPS } from './entries'
import { approveTask } from './store'
import { dragTask, useDropTarget } from './task-drag'
import { DelegateIcon, GroupIcon, Handle, PriorityIcon, TaskChips } from './task-marks'

interface ListProps {
  entries: readonly Entry[]
  tasks: readonly Task[]
  onOpen: (task: TaskId) => void
}

/** The project's tasks grouped by where they stand, what needs the user first, as Linear lists. */
export function TaskList({ entries, tasks, onOpen }: ListProps) {
  const [folded, setFolded] = useState<ReadonlySet<Group>>(FOLDED)
  const toggle = (group: Group) =>
    setFolded((before) => {
      const after = new Set(before)
      if (!after.delete(group)) after.add(group)
      return after
    })

  return (
    <div data-task-list className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-3">
      {GROUPS.map(({ id, label }) => {
        const inGroup = entries.filter((entry) => entry.group === id)
        if (inGroup.length === 0) return null
        const open = !folded.has(id)
        return (
          <Collapsible
            key={id}
            open={open}
            onOpenChange={() => toggle(id)}
            render={<section aria-label={label} className="pt-1" />}
          >
            <h2 className="sticky top-0 z-10 flex h-8 items-center gap-2 rounded-md bg-card px-2 text-[12.5px] text-subtle-foreground">
              <CollapsibleTrigger className="flex min-w-0 flex-1 items-center gap-2 text-left">
                <Icon
                  icon={open ? ArrowDown01Icon : ArrowRight01Icon}
                  size="xs"
                  className="text-faint"
                />
                <GroupIcon group={id} />
                {label}
                <span className="text-muted-foreground tabular-nums">{inGroup.length}</span>
              </CollapsibleTrigger>
              {id === 'triage' && (
                <Button
                  variant="ghost"
                  className="h-6 px-2 text-[12px]"
                  onClick={() => {
                    for (const entry of inGroup) approveTask(entry.task.id)
                  }}
                >
                  {inGroup.length === 1 ? 'Approve' : 'Approve all'}
                </Button>
              )}
            </h2>
            <CollapsibleContent className="-m-px p-px">
              <ItemGroup className="gap-0">
                {inGroup.map((entry) => (
                  <TaskRow
                    key={entry.task.id}
                    entry={entry}
                    entries={entries}
                    tasks={tasks}
                    onOpen={onOpen}
                  />
                ))}
              </ItemGroup>
            </CollapsibleContent>
          </Collapsible>
        )
      })}
    </div>
  )
}

function TaskRow({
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
    <Item
      render={<li />}
      {...dragTask(entry)}
      {...drop.handlers}
      data-mine={entry.mine || undefined}
      className={cn(
        entry.mine && 'bg-selected',
        'group/row relative grid h-9 grid-cols-[16px_52px_16px_minmax(6rem,1fr)_minmax(0,auto)_16px] flex-nowrap gap-2.5 rounded-md border-0 px-2 py-0 text-[13px] transition-none hover:bg-hover has-[[data-task-open]:focus-visible]:bg-hover has-[[data-task-open]:focus-visible]:ring-1 has-[[data-task-open]:focus-visible]:ring-ring',
        drop.over &&
          'before:absolute before:inset-x-2 before:-top-px before:h-0.5 before:rounded-full before:bg-primary',
      )}
    >
      <PriorityIcon priority={task.priority} />
      <Handle task={task} />
      <GroupIcon group={group} />
      <Button
        variant="link"
        data-task-open
        onClick={() => onOpen(task.id)}
        onKeyDown={moveFocus}
        className="h-auto min-w-0 scroll-mt-9 justify-start p-0 text-left text-[length:inherit] font-normal text-foreground outline-none after:absolute after:inset-0"
      >
        <span className="truncate">{task.title}</span>
      </Button>
      <span className="relative flex min-w-0 items-center gap-1.5 overflow-hidden">
        {group === 'triage' && (
          <Button
            variant="secondary"
            className="h-6 px-2 text-[12px] opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100"
            onClick={() => approveTask(task.id)}
          >
            Approve
          </Button>
        )}
        <TaskChips entry={entry} tasks={tasks} />
      </span>
      <DelegateIcon task={task} />
    </Item>
  )
}

const STEPS: Partial<Record<string, 1 | -1>> = { ArrowDown: 1, j: 1, ArrowUp: -1, k: -1 }

/** ↑↓ (or j and k) move between tasks, Home and End to the ends; Enter opens one. */
function moveFocus(event: KeyboardEvent<HTMLButtonElement>): void {
  if (event.metaKey || event.ctrlKey || event.altKey) return
  const list = event.currentTarget.closest('[data-task-list]')
  const rows = [...(list?.querySelectorAll<HTMLElement>('[data-task-open]') ?? [])]
  const at = rows.indexOf(event.currentTarget)
  const step = STEPS[event.key]
  let next: HTMLElement | undefined
  if (step !== undefined) next = rows[at + step]
  else if (event.key === 'Home') next = rows[0]
  else if (event.key === 'End') next = rows.at(-1)
  else return
  event.preventDefault()
  next?.focus()
  next?.scrollIntoView({ block: 'nearest' })
}
