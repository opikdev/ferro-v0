import type { Project, Thread, WorkIn } from '@ferro/protocol'
import { LaptopIcon } from '@hugeicons/core-free-icons'

import { Icon } from '@/components/icon'
import { useLineChoice } from '@/features/line/store'

import { BAR_CHIP } from './bar-chip'
import { openThread, useThreads } from './store'

/**
 * Where the next task in `project` works, and the thread already in its checkout. Only one
 * works there at a time, so while one does, the next gets a worktree.
 */
export function useWorkIn(project: Project | undefined): {
  workIn: WorkIn
  holder: Thread | undefined
} {
  const chosen = useLineChoice((state) => state.workIn)
  const holder = useThreads((state) =>
    state.threads.find(
      (thread) =>
        thread.project === project?.id &&
        thread.kind === 'task' &&
        thread.archivedAt === null &&
        thread.worktree.path === project.path,
    ),
  )
  return { workIn: holder ? 'worktree' : chosen, holder }
}

/** A plain folder's one place to work, or the thread already working there. */
export function FolderChip({ project }: { project: Project }) {
  const { holder } = useWorkIn(project)
  if (!holder) {
    return (
      <span className="inline-flex h-6.5 items-center gap-1.5 px-1.5 whitespace-nowrap">
        <Icon icon={LaptopIcon} />
        In the folder
      </span>
    )
  }
  return (
    <button type="button" onClick={() => openThread(holder.id)} className={BAR_CHIP}>
      <Icon icon={LaptopIcon} />
      <span className="truncate">“{holder.title}” works in the folder. Open it</span>
    </button>
  )
}
