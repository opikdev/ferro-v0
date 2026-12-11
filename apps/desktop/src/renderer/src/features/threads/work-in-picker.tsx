import type { Project, Thread, WorkIn } from '@ferro/protocol'
import { ArrowDown01Icon, GitForkIcon, LaptopIcon } from '@hugeicons/core-free-icons'

import { Icon } from '@/components/icon'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuItemText,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { chooseWorkIn, useLineChoice } from '@/features/line/store'

import { BAR_CHIP } from './bar-chip'
import { openThread, useThreads } from './store'

const PLACES = {
  worktree: {
    name: 'New worktree',
    icon: GitForkIcon,
    detail: 'A copy of its own, so your files stay as they are',
  },
  checkout: {
    name: 'Current checkout',
    icon: LaptopIcon,
    detail: 'Your own folder, one thread at a time, no workflow',
  },
} as const

const ORDER: WorkIn[] = ['worktree', 'checkout']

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

/** Where a new task's agent works: a worktree of its own, or the project's checkout. */
export function WorkInPicker({ project }: { project: Project }) {
  const { workIn, holder } = useWorkIn(project)
  const current = PLACES[workIn]

  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label="Where it works" className={BAR_CHIP}>
        <Icon icon={current.icon} />
        {current.name}
        <Icon icon={ArrowDown01Icon} />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="min-w-72">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Works in</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={workIn}>
            {ORDER.map((place) =>
              place === 'checkout' && holder ? (
                <DropdownMenuItem
                  key={place}
                  onClick={() => openThread(holder.id)}
                  className="items-start"
                >
                  <Icon icon={PLACES[place].icon} className="mt-2" />
                  <DropdownMenuItemText
                    title={PLACES[place].name}
                    description={`“${holder.title}” works there now. Open it`}
                  />
                </DropdownMenuItem>
              ) : (
                <DropdownMenuRadioItem
                  key={place}
                  value={place}
                  onClick={() => chooseWorkIn(place)}
                  className="items-start"
                >
                  <Icon icon={PLACES[place].icon} className="mt-2" />
                  <DropdownMenuItemText
                    title={PLACES[place].name}
                    description={PLACES[place].detail}
                  />
                </DropdownMenuRadioItem>
              ),
            )}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
