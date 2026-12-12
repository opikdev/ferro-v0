import type { Thread } from '@ferro/protocol'
import { CheckListIcon } from '@hugeicons/core-free-icons'

import { Icon } from '@/components/icon'
import { Badge } from '@/components/ui/badge'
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
    <Badge className={cn('max-w-[45%]', summary.column === 'needsYou' && 'text-attention')}>
      <Icon icon={CheckListIcon} />
      <span className="truncate">{goal.state === 'running' ? 'Planning' : summary.text}</span>
    </Badge>
  )
}
