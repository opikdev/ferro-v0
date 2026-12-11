import type { ProjectId, TaskId, Thread } from '@ferro/protocol'
import { Add01Icon, KanbanIcon, LeftToRightListBulletIcon } from '@hugeicons/core-free-icons'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { resolve, useAgents } from '@/features/agents/store'
import { useLayout } from '@/features/layout/store'
import { ProjectTile } from '@/features/threads/project-tile'
import { projectOf, useThreads } from '@/features/threads/store'

import { entriesOf } from './board'
import { useTasks } from './store'
import { TaskColumns } from './task-columns'
import { TaskDetail } from './task-detail'
import { TaskList } from './task-list'

type View = 'list' | 'board'

/** List or Board, kept for next time; the List is Linear's default and reads best. */
const useBoardView = create<{ view: View }>()(
  persist((): { view: View } => ({ view: 'list' }), { name: 'ferro.board' }),
)

/** What the card shows: the tasks, one task, or a new one being written. */
type Page = { type: 'tasks' } | { type: 'task'; task: TaskId } | { type: 'new' }

const TASKS: Page = { type: 'tasks' }

/** Each project's page, so a task opened from elsewhere shows on its Board. */
const usePages = create<Partial<Record<ProjectId, Page>>>()(() => ({}))

/** Shows `task` on the Board, bringing a Board card up. */
export function openOnBoard(task: { id: TaskId; project: ProjectId }) {
  usePages.setState({ [task.project]: { type: 'task', task: task.id } })
  useLayout.getState().show('board')
}

/** A Board card's body: the tasks of the project its thread is in. */
export function BoardView({ thread }: { thread: Thread }) {
  const threads = useThreads((state) => state.threads)
  const project = useThreads((state) => projectOf(state.projects, thread.project))
  const tasks = useTasks((state) => state.tasks)
  const view = useBoardView((state) => state.view)
  const agents = useAgents((state) => state.agents)
  const choice = useAgents((state) => state.choice)
  const page = usePages((state) => state[thread.project]) ?? TASKS
  const setPage = (next: Page) => usePages.setState({ [thread.project]: next })
  const entries = entriesOf(thread.project, tasks, threads)
  const open = (task: TaskId) => setPage({ type: 'task', task })
  const back = () => setPage(TASKS)
  const shown = page.type === 'task' ? tasks.find((task) => task.id === page.task) : undefined

  if (page.type === 'new' || shown) {
    const agent = agents ? resolve(agents, choice) : null
    return (
      <TaskDetail
        // Fresh fields for each task opened.
        key={shown?.id ?? 'new'}
        task={shown ?? null}
        project={thread.project}
        defaults={agent ?? { runtime: thread.runtime, model: thread.model, effort: thread.effort }}
        tasks={tasks}
        onClose={back}
        onOpen={open}
      />
    )
  }

  return (
    <div role="tabpanel" className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-none items-center gap-2 px-1.5 pb-1.5">
        <span className="inline-flex h-6 min-w-0 items-center gap-1.5 rounded-full bg-raised px-2.25 text-[12px] text-subtle-foreground">
          {project && <ProjectTile project={project} small />}
          <span className="truncate">{project?.name}</span>
        </span>
        <ToggleGroup
          aria-label="View"
          value={[view]}
          onValueChange={(pressed) => {
            const next = pressed.find((each): each is View => each === 'list' || each === 'board')
            if (next) useBoardView.setState({ view: next })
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
        <div className="grid flex-1 place-items-center p-5 text-center">
          <div className="flex max-w-64 flex-col items-center gap-1">
            <p className="text-subtle-foreground">No tasks yet</p>
            <p className="text-muted-foreground">
              Add what this project needs, or start a goal and the Planner splits it into tasks.
            </p>
          </div>
        </div>
      ) : view === 'list' ? (
        <TaskList entries={entries} tasks={tasks} onOpen={open} />
      ) : (
        <TaskColumns entries={entries} tasks={tasks} onOpen={open} />
      )}
    </div>
  )
}
