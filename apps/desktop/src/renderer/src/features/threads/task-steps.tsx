import type { Item, Tool } from '@ferro/protocol'
import { Search01Icon, Task01Icon, TaskAdd01Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { handleOf } from '@/features/tasks/entries'
import { useTasks } from '@/features/tasks/store'
import { openInTasks } from '@/features/tasks/tasks-view'

import { BOARD_SERVER } from './steps'
import { useThreads } from './store'

const HANDLE = /^[A-Za-z]+-\d+/

interface Look {
  icon: IconSvgElement
  running: string
  failed: string
}

const LOOKS: Record<string, Look> = {
  get_task: { icon: Task01Icon, running: 'Reading the task', failed: 'Couldn’t read the task' },
  search_tasks: {
    icon: Search01Icon,
    running: 'Searching tasks',
    failed: 'Couldn’t search tasks',
  },
  file_task: {
    icon: TaskAdd01Icon,
    running: 'Filing a follow-up',
    failed: 'Couldn’t file a follow-up',
  },
}

/**
 * How a call to one of the task tools reads in the trace, or null for any other tool. Only a
 * search's list and a failure's reason open below it: a filed task's title already says it.
 */
export function taskStep(
  tool: Tool,
  status: Item['status'],
  failed: boolean,
): { icon: IconSvgElement; title: ReactNode; opens: boolean } | null {
  const look = tool.server === BOARD_SERVER ? LOOKS[tool.target] : undefined
  if (!look || status === 'interrupted' || status === 'denied') return null
  if (status === 'running') return { icon: look.icon, title: look.running, opens: false }
  if (failed) return { icon: look.icon, title: look.failed, opens: true }
  return { icon: look.icon, title: doneTitle(tool), opens: tool.target === 'search_tasks' }
}

function doneTitle(tool: Tool): ReactNode {
  const output = tool.output ?? ''
  switch (tool.target) {
    case 'get_task': {
      const handle = HANDLE.exec(output)?.[0]
      return handle ? (
        <>
          Read <TaskLink handle={handle} />
        </>
      ) : (
        'Read the task'
      )
    }
    case 'file_task': {
      const filed = /^(?:Filed|Already filed as) ([A-Za-z]+-\d+)/.exec(output)?.[1]
      if (filed) {
        return (
          <>
            Filed <TaskLink handle={filed} />
          </>
        )
      }
      return 'Found it in tasks already'
    }
    default:
      return 'Searched tasks'
  }
}

/** A task's handle, which opens it in Tasks when it names exactly one task. */
function TaskLink({ handle }: { handle: string }) {
  const tasks = useTasks((state) => state.tasks)
  const projects = useThreads((state) => state.projects)
  const named = tasks.filter(
    (task) =>
      handleOf(
        task,
        projects.find((project) => project.id === task.project),
      ) === handle.toUpperCase(),
  )
  const task = named.length === 1 ? named[0] : undefined
  if (!task) return <span className="tabular-nums">{handle}</span>
  return (
    <Button
      variant="link"
      className="inline h-auto p-0 font-[inherit] text-[length:inherit] text-inherit tabular-nums underline decoration-faint underline-offset-2 hover:text-inherit hover:decoration-current"
      onClick={() => openInTasks(task)}
    >
      {handle}
    </Button>
  )
}
