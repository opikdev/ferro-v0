import type { Project, ProjectId, TaskId, Thread } from '@ferro/protocol'
import {
  Add01Icon,
  ArrowDown01Icon,
  KanbanIcon,
  LeftToRightListBulletIcon,
} from '@hugeicons/core-free-icons'
import { useEffect, useMemo, useRef, useState } from 'react'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useLayout } from '@/features/layout/store'
import { resolve, useProviders } from '@/features/providers/store'
import { pickedProject } from '@/features/threads/compose-project'
import { ownProjects } from '@/features/threads/compose-project'
import { ProjectTile } from '@/features/threads/project-tile'
import { useThreads } from '@/features/threads/store'

import { entriesOf, threadTasks } from './board'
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

/** The Board of every project, on the new-thread screen. */
const ALL = ''

/** Each project's page, and the all-projects one, so a task opened from elsewhere shows. */
const usePages = create<Partial<Record<string, Page>>>()(() => ({}))

/** The project the all-projects Board is narrowed to; `null` for all of them. */
const useAllProject = create<{ project: ProjectId | null }>()(
  persist((): { project: ProjectId | null } => ({ project: null }), {
    name: 'ferro.board.project',
  }),
)

/** Shows `task` on the Board of the column the user is in, bringing a Board card up. */
export function openOnBoard(task: { id: TaskId; project: ProjectId }) {
  const page: Page = { type: 'task', task: task.id }
  usePages.setState({ [task.project]: page, [ALL]: page })
  useLayout.getState().show('board')
}

const NONE: ReadonlySet<TaskId> = new Set()

/**
 * A Board card's body: beside a thread, its project's tasks with the thread's own marked; on the
 * new-thread screen (`null`), every project's, narrowed to one if the user picks it.
 */
export function BoardView({ scope }: { scope: Thread | null }) {
  const threads = useThreads((state) => state.threads)
  const projects = ownProjects(useThreads((state) => state.projects))
  const composeProject = useThreads((state) => pickedProject(state.composeProject))
  const tasks = useTasks((state) => state.tasks)
  const view = useBoardView((state) => state.view)
  const providers = useProviders((state) => state.providers)
  const choice = useProviders((state) => state.choice)
  const picked = useAllProject((state) => state.project)
  const [onlyMine, setOnlyMine] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const filter = scope ? scope.project : picked
  const key = scope ? scope.project : ALL
  const page = usePages((state) => state[key]) ?? TASKS
  const setPage = (next: Page) => usePages.setState({ [key]: next })
  const mine = useMemo(() => (scope ? threadTasks(scope, tasks) : NONE), [scope, tasks])
  const marked = entriesOf(filter, tasks, threads, mine)
  const entries = onlyMine ? marked.filter((entry) => entry.mine) : marked
  const open = (task: TaskId) => setPage({ type: 'task', task })
  const back = () => setPage(TASKS)
  const shown = page.type === 'task' ? tasks.find((task) => task.id === page.task) : undefined
  const agent = providers ? resolve(providers, choice) : null
  const defaults =
    agent ?? (scope && { provider: scope.provider, model: scope.model, effort: scope.effort })
  const newIn = filter ?? composeProject ?? projects[0]?.id

  // The thread's own task comes into view, so the Board opens on what this thread is doing.
  const listing = page.type === 'tasks' ? scope?.id : undefined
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
  if (page.type === 'new' && newIn !== undefined && defaults) {
    return (
      <TaskDetail
        key="new"
        task={null}
        project={newIn}
        defaults={defaults}
        tasks={tasks}
        onClose={back}
        onOpen={open}
      />
    )
  }

  const project = projects.find((each) => each.id === filter)
  return (
    <div ref={root} role="tabpanel" className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-none items-center gap-2 px-1.5 pb-1.5">
        {/* Beside a thread, its column's header already names the project. */}
        {!scope && <ProjectFilter projects={projects} picked={project ?? null} />}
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
        {newIn !== undefined && defaults && (
          <Button variant="secondary" onClick={() => setPage({ type: 'new' })}>
            <Icon icon={Add01Icon} />
            New task
          </Button>
        )}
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

/** On the all-projects Board: every project, or one picked from the list. */
function ProjectFilter({
  projects,
  picked,
}: {
  projects: readonly Project[]
  picked: Project | null
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="inline-flex h-6 min-w-0 items-center gap-1.5 rounded-full bg-raised px-2.25 text-[12px] text-subtle-foreground hover:bg-hover hover:text-foreground">
        {picked && <ProjectTile project={picked} small />}
        <span className="truncate">{picked?.name ?? 'All projects'}</span>
        <Icon icon={ArrowDown01Icon} size="xs" className="text-faint" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup
          value={picked?.id ?? ALL}
          onValueChange={(value: string) =>
            useAllProject.setState({ project: value === ALL ? null : value })
          }
        >
          <DropdownMenuRadioItem value={ALL}>All projects</DropdownMenuRadioItem>
          {projects.map((project) => (
            <DropdownMenuRadioItem key={project.id} value={project.id}>
              <ProjectTile project={project} small />
              {project.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
