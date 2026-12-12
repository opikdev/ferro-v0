import type { Issue, Project, Provider, Task } from '@ferro/protocol'
import { GithubIcon, Task01Icon } from '@hugeicons/core-free-icons'
import { useState } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { useFetched } from '@/features/daemon/use-fetched'

import { handleOf } from './board'
import { issuePrompt } from './issue-list'
import { approveTask, createTask, startTask, useTasks } from './store'

/** Rows shown at most; the rest wait on the Board. */
const SHOWN = 5
const READY_STATUSES = new Set<Task['status']>(['triage', 'backlog'])

/**
 * Work that's ready to hand an agent: the project's tasks waiting in Triage or Backlog, then its
 * GitHub issues that aren't tasks yet. Picking an issue puts it in the box to send now.
 */
export function ReadyList({
  project,
  provider,
  onPick,
}: {
  project: Project
  provider: Provider
  onPick: (issue: Issue) => void
}) {
  const tasks = useTasks((state) => state.tasks)
  const issues = useFetched(
    project.id,
    () => window.ferro.request('issue.list', { project: project.id }),
    0,
  )
  const waiting = tasks
    .filter(
      (task) =>
        task.project === project.id &&
        task.delegate === 'agent' &&
        task.parent === null &&
        READY_STATUSES.has(task.status),
    )
    .toSorted((a, b) => Number(b.status === 'triage') - Number(a.status === 'triage'))
  const linked = (issue: Issue) => tasks.some((task) => task.description.includes(issue.url))
  const open = issues.state === 'ready' ? issues.value.filter((issue) => !linked(issue)) : []
  const shownTasks = waiting.slice(0, SHOWN)
  const shownIssues = open.slice(0, SHOWN - shownTasks.length)
  const more = waiting.length - shownTasks.length
  if (shownTasks.length === 0 && shownIssues.length === 0) return null

  return (
    <section aria-label="Ready to start" className="w-[min(680px,100%)]">
      <h2 className="px-1 pb-1.5 text-[12px] text-muted-foreground">Ready to start</h2>
      <ul>
        {shownTasks.map((task) => (
          <TaskRow key={task.id} task={task} project={project} />
        ))}
        {shownIssues.map((issue) => (
          <IssueRow
            key={issue.number}
            issue={issue}
            project={project}
            provider={provider}
            onPick={onPick}
          />
        ))}
      </ul>
      {more > 0 && <p className="px-2.5 pt-1 text-[12px] text-faint">{more} more on the Board</p>}
    </section>
  )
}

function TaskRow({ task, project }: { task: Task; project: Project }) {
  const triage = task.status === 'triage'
  return (
    <li className="group flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 hover:bg-hover">
      <Icon icon={Task01Icon} className="flex-none text-muted-foreground" />
      <span className="w-14 flex-none text-[12px] text-muted-foreground tabular-nums">
        {handleOf(task, project)}
      </span>
      <span className="min-w-0 flex-1 truncate">{task.title}</span>
      {triage && <span className="text-[11.5px] text-faint">Filed by an agent</span>}
      <Button
        size="pick"
        variant="ghost"
        onClick={() => (triage ? approveTask(task.id) : startTask(task.id))}
      >
        {triage ? 'Approve' : 'Start'}
      </Button>
    </li>
  )
}

function IssueRow({
  issue,
  project,
  provider,
  onPick,
}: {
  issue: Issue
  project: Project
  provider: Provider
  onPick: (issue: Issue) => void
}) {
  const [making, setMaking] = useState(false)
  const makeTask = async () => {
    setMaking(true)
    await createTask({
      project: project.id,
      status: 'backlog',
      title: issue.title,
      description: issuePrompt(issue),
      criteria: [],
      priority: 'none',
      parent: null,
      blockedBy: [],
      delegate: 'agent',
      workflow: 'ship',
      provider,
      model: null,
      effort: null,
      agent: null,
    })
    setMaking(false)
  }
  return (
    <li className="group flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 hover:bg-hover">
      <Icon icon={GithubIcon} className="flex-none text-muted-foreground" />
      <span className="w-14 flex-none text-[12px] text-muted-foreground tabular-nums">
        #{issue.number}
      </span>
      <button
        type="button"
        onClick={() => onPick(issue)}
        className="min-w-0 flex-1 truncate text-left"
        title="Put it in the box"
      >
        {issue.title}
      </button>
      {!making && (
        <Button
          size="pick"
          variant="ghost"
          className="opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
          onClick={() => void makeTask()}
        >
          Make a task
        </Button>
      )}
    </li>
  )
}
