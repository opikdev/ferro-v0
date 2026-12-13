import type { ProjectId, TaskId, Thread } from '@ferro/protocol'
import { Add01Icon, KanbanIcon, LeftToRightListBulletIcon } from '@hugeicons/core-free-icons'
import { useEffect, useMemo, useRef, useState } from 'react'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useLayout } from '@/features/layout/store'
import { resolve, useProviders } from '@/features/providers/store'
import { useThreads } from '@/features/threads/store'

import { entriesOf, threadTasks } from './entries'
import { useTasks } from './store'
import { TaskColumns } from './task-columns'
import { TaskDetail } from './task-detail'
import { TaskList } from './task-list'

type View = 'list' | 'board'

/** List or Board, kept for next time; the List is Linear's default and reads best. */
const useTasksView = create<{ view: View }>()(
  persist(
    (): { view: View } => ({ view: 'list' }), // Saved under the name Tasks had before, so the choice carries over.
    { name: 'ferro.board' },
  ),
)

/** What the card shows: the tasks, one task, or a new one being written. */
type Page = { type: 'tasks' } | { type: 'task'; task: TaskId } | { type: 'new' }

const TASKS: Page = { type: 'tasks' }

/** Each project's page, so a task opened from elsewhere shows. */
const usePages = create<Partial<Record<string, Page>>>()(() => ({}))

/** Shows `task` in the Tasks of the column the user is in, bringing a Tasks card up. */
export function openInTasks(task: { id: TaskId; project: ProjectId }) {
  const page: Page = { type: 'task', task: task.id }
  usePages.setState({ [task.project]: page })
  useLayout.getState().show('tasks')
}

/** A Tasks card's body: the thread's project's tasks, with the thread's own marked. */
export function TasksView({ scope }: { scope: Thread }) {
  const threads = useThreads((state) => state.threads)
  const tasks = useTasks((state) => state.tasks)
  const view = useTasksView((state) => state.view)
  const providers = useProviders((state) => state.providers)
  const choice = useProviders((state) => state.choice)
  const [onlyMine, setOnlyMine] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const project = scope.project
  const page = usePages((state) => state[project]) ?? TASKS
  const setPage = (next: Page) => usePages.setState({ [project]: next })
  const mine = useMemo(() => threadTasks(scope, tasks), [scope, tasks])
  const marked = entriesOf(project, tasks, threads, mine)
  const entries = onlyMine ? marked.filter((entry) => entry.mine) : marked
  const open = (task: TaskId) => setPage({ type: 'task', task })
  const back = () => setPage(TASKS)
  const shown = page.type === 'task' ? tasks.find((task) => task.id === page.task) : undefined
  const agent = providers ? resolve(providers, choice) : null
  const defaults = agent ?? { provider: scope.provider, model: scope.model, effort: scope.effort }

  // The thread's own task comes into view, so Tasks opens on what this thread is doing.
  const listing = page.type === 'tasks' ? scope.id : undefined
  useEffect(() => {
    if (listing === undefined) return
    root.current?.querySelector('[data-mine]')?.scrollIntoView({ block: 'nearest' })
  }, [listing])

  if (shown) {
    return (
      <TaskDetail
        // Fresh fields for each task opened.
        key={shown.id}
        task={shown}
        project={shown.project}
        defaults={
          defaults ?? { provider: shown.provider, model: shown.model, effort: shown.effort }
        }
        tasks={tasks}
        onClose={back}
        onOpen={open}
      />
    )
  }
  if (page.type === 'new') {
    return (
      <TaskDetail
        key="new"
        task={null}
        project={project}
        defaults={defaults}
        tasks={tasks}
        onClose={back}
        onOpen={open}
      />
    )
  }

  return (
    <div ref={root} role="tabpanel" className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-none items-center gap-2 px-1.5 pb-1.5">
        {mine.size > 0 && (
          <ToggleGroup
            aria-label="Show"
            value={onlyMine ? ['mine'] : []}
            onValueChange={(pressed) => setOnlyMine(pressed.includes('mine'))}
          >
            <ToggleGroupItem value="mine">This thread</ToggleGroupItem>
          </ToggleGroup>
        )}
        <ToggleGroup
          aria-label="View"
          value={[view]}
          onValueChange={(pressed) => {
            const next = pressed.find((each): each is View => each === 'list' || each === 'board')
            if (next) useTasksView.setState({ view: next })
          }}
        >
          <ToggleGroupItem value="list" aria-label="List">
            <Icon icon={LeftToRightListBulletIcon} />
          </ToggleGroupItem>
          <ToggleGroupItem value="board" aria-label="Board">
            <Icon icon={KanbanIcon} />
          </ToggleGroupItem>
        </ToggleGroup>
        <span className="flex-1" />
        <Button variant="secondary" onClick={() => setPage({ type: 'new' })}>
          <Icon icon={Add01Icon} />
          New task
        </Button>
      </div>
      {entries.length === 0 ? (
        <Empty className="text-wrap">
          <EmptyHeader className="max-w-64">
            <EmptyTitle className="text-subtle-foreground">No tasks yet</EmptyTitle>
            <EmptyDescription className="text-[13px]">
              Add what this project needs, or start a goal and the Planner splits it into tasks.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : view === 'list' ? (
        <TaskList entries={entries} tasks={tasks} onOpen={open} />
      ) : (
        <TaskColumns entries={entries} tasks={tasks} onOpen={open} />
      )}
    </div>
  )
}
