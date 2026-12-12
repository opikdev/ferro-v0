import type { GoalTasks, Thread } from '@ferro/protocol'
import { useRef, useState } from 'react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from '@/components/ui/field'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { useThreads } from '@/features/threads/store'

import { confirmDelete } from './act'
import { useSidebarUi } from './store'
import { oneLine } from './truncated-title'

/** How many titles a bulk delete lists before "and N more". */
const LISTED = 5

/** Says exactly what goes, because nothing deleted comes back. */
export function DeleteDialog() {
  const ids = useSidebarUi((ui) => ui.deleting)
  const archived = useSidebarUi((ui) => ui.archived)
  const live = useThreads((state) => state.threads)
  const threads = ids.flatMap(
    (id) =>
      live.find((thread) => thread.id === id) ?? archived?.find((thread) => thread.id === id) ?? [],
  )
  const open = threads.length > 0

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) useSidebarUi.setState({ deleting: [] })
      }}
    >
      {open && <DeleteBody threads={threads} />}
    </AlertDialog>
  )
}

function DeleteBody({ threads }: { threads: readonly Thread[] }) {
  const children = useThreads((state) => state.threads)
  const [only] = threads
  const goal = threads.length === 1 && only?.kind === 'goal' ? only : undefined
  const tasks = goal ? children.filter((thread) => thread.goal === goal.id) : []
  const anyRunning = threads.some((thread) => thread.state === 'running')
  const running = tasks.filter((thread) => thread.state === 'running').length
  const [choice, setChoice] = useState<GoalTasks>('keep')
  const cancel = useRef<HTMLButtonElement>(null)
  const prs = threads.filter((thread) => thread.line?.pr && thread.line.stage !== 'done').length

  return (
    <AlertDialogContent
      initialFocus={cancel}
      onKeyDown={(event) => {
        if (tasks.length === 0) return
        if (event.key === '1') setChoice('keep')
        else if (event.key === '2') setChoice('delete')
      }}
    >
      <AlertDialogHeader>
        <AlertDialogTitle>
          {only && threads.length === 1
            ? `Delete “${oneLine(only.title)}”?`
            : `Delete ${threads.length} threads?`}
        </AlertDialogTitle>
        <AlertDialogDescription>
          {goal
            ? tasks.length > 0
              ? `It has ${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}${running > 0 ? `, ${running} of them running` : ''}.`
              : 'This removes the goal and its plan. The project’s own checkout stays.'
            : threads.length === 1
              ? `This ${anyRunning ? 'stops its agent and removes' : 'removes'} the thread, its worktree and any unmerged work on its branch.`
              : `This ${anyRunning ? 'stops their agents and removes' : 'removes'} the threads, their worktrees and any unmerged work on their branches.`}
          {prs > 0 && ' The pull request on GitHub stays open.'}
        </AlertDialogDescription>
      </AlertDialogHeader>
      {threads.length > 1 && (
        <ul className="flex flex-col gap-0.5 text-subtle-foreground">
          {threads.slice(0, LISTED).map((thread) => (
            <li key={thread.id} className="truncate">
              {oneLine(thread.title)}
            </li>
          ))}
          {threads.length > LISTED && (
            <li className="text-muted-foreground">and {threads.length - LISTED} more</li>
          )}
        </ul>
      )}
      {tasks.length > 0 && (
        <RadioGroup
          aria-label="Its tasks"
          value={choice}
          onValueChange={(value) => setChoice(value === 'delete' ? 'delete' : 'keep')}
          className="gap-1"
        >
          <Choice
            value="keep"
            title="Keep its tasks"
            detail="They carry on as threads of their own."
          />
          <Choice
            value="delete"
            title="Delete its tasks too"
            detail={`${running > 0 ? `Stops ${running} ${running === 1 ? 'agent' : 'agents'} and removes` : 'Removes'} their worktrees and unmerged work.`}
          />
        </RadioGroup>
      )}
      <AlertDialogFooter>
        <AlertDialogCancel ref={cancel}>Cancel</AlertDialogCancel>
        <AlertDialogAction onClick={() => void confirmDelete(tasks.length > 0 ? choice : null)}>
          {threads.length === 1 ? 'Delete thread' : `Delete ${threads.length} threads`}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  )
}

/** One answer for the goal's tasks; 1 and 2 pick them from the keyboard. */
function Choice({ value, title, detail }: { value: GoalTasks; title: string; detail: string }) {
  return (
    <FieldLabel className="cursor-pointer has-data-checked:border-transparent has-data-checked:bg-hover has-[>[data-slot=field]]:border-transparent has-[>[data-slot=field]]:not-has-[:disabled,[data-disabled]]:hover:bg-hover *:data-[slot=field]:px-2.5 *:data-[slot=field]:py-2 dark:has-data-checked:border-transparent dark:has-data-checked:bg-hover">
      <Field orientation="horizontal" className="gap-2.5">
        <RadioGroupItem value={value} className="mt-0.5" />
        <FieldContent>
          <FieldTitle className="text-[13px] font-normal text-foreground">{title}</FieldTitle>
          <FieldDescription className="text-[12px]">{detail}</FieldDescription>
        </FieldContent>
      </Field>
    </FieldLabel>
  )
}
