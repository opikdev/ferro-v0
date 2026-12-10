import type { Thread } from '@ferro/protocol'
import { CheckListIcon } from '@hugeicons/core-free-icons'

import { Icon } from '@/components/icon'
import { useThreads } from '@/features/threads/store'
import { cn } from '@/lib/utils'

import { goalSummary, piecesOf } from './progress'
import { useTasks } from './store'

/** A goal's header chip: how its tasks are going, amber while some need the user. */
export function GoalChip({ goal }: { goal: Thread }) {
  const tasks = useTasks((state) => state.tasks)
  const threads = useThreads((state) => state.threads)
  const summary = goalSummary(piecesOf(goal, tasks, threads), tasks)

  return (
    <span
      className={cn(
        'inline-flex h-6 max-w-[45%] items-center gap-1.5 rounded-full bg-raised px-2.25 text-[12px] text-subtle-foreground',
        summary.column === 'needsYou' && 'text-attention',
      )}
    >
      <Icon icon={CheckListIcon} />
      <span className="truncate">{goal.state === 'running' ? 'Planning' : summary.text}</span>
    </span>
  )
}
