import type { Project, Thread, WorkIn } from '@ferro/protocol'
import {
  ArrowDown01Icon,
  ArrowRight01Icon,
  GitForkIcon,
  LaptopIcon,
} from '@hugeicons/core-free-icons'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ItemContent, ItemDescription, ItemTitle } from '@/components/ui/item'
import { chooseWorkIn, useLineChoice } from '@/features/line/store'
import { cn } from '@/lib/utils'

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
    <Button
      variant="ghost"
      onClick={() => openThread(holder.id)}
      className={cn(BAR_CHIP, 'h-6.5 px-1.5 text-[length:inherit] font-normal')}
    >
      <Icon icon={LaptopIcon} />
      <span className="truncate">“{holder.title}” works in the folder. Open it</span>
    </Button>
  )
}

const PLACES: Record<WorkIn, { label: string; icon: typeof GitForkIcon }> = {
  worktree: { label: 'Separate copy', icon: GitForkIcon },
  checkout: { label: 'This folder', icon: LaptopIcon },
}

function isWorkIn(value: unknown): value is WorkIn {
  return value === 'worktree' || value === 'checkout'
}

/**
 * Where a new task's agent works: a separate copy (a worktree) or the project's own folder. Only
 * one task works in the folder at a time, so while one does it offers that thread instead.
 * `onChange` follows a change, as the branch picked means another thing in the other place.
 */
export function WorkInChip({ project, onChange }: { project: Project; onChange: () => void }) {
  const { workIn, holder } = useWorkIn(project)
  const place = PLACES[workIn]
  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={`Works in: ${place.label}`} className={BAR_CHIP}>
        <Icon icon={place.icon} />
        {place.label}
        <Icon icon={ArrowDown01Icon} />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-80">
        <DropdownMenuRadioGroup
          value={workIn}
          onValueChange={(next: unknown) => {
            if (!isWorkIn(next) || next === workIn) return
            chooseWorkIn(next)
            onChange()
          }}
        >
          <DropdownMenuRadioItem value="worktree" closeOnClick className="items-start">
            <Icon icon={GitForkIcon} className="mt-2" />
            <ItemContent className="min-w-0 gap-0 py-1.75">
              <ItemTitle className="line-clamp-none block w-auto text-[13px] leading-normal font-normal text-foreground">
                {PLACES.worktree.label}
              </ItemTitle>
              <ItemDescription className="line-clamp-none text-[11.5px] leading-[1.4]">
                Your files stay as they are
              </ItemDescription>
            </ItemContent>
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem
            value="checkout"
            closeOnClick
            disabled={holder !== undefined}
            className="items-start"
          >
            <Icon icon={LaptopIcon} className="mt-2" />
            <ItemContent className="min-w-0 gap-0 py-1.75">
              <ItemTitle className="line-clamp-none block w-auto text-[13px] leading-normal font-normal text-foreground">
                {PLACES.checkout.label}
              </ItemTitle>
              <ItemDescription className="line-clamp-none text-[11.5px] leading-[1.4]">
                {holder
                  ? `“${holder.title}” works there now.`
                  : 'Edits your files, one task at a time'}
              </ItemDescription>
            </ItemContent>
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        {holder && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => openThread(holder.id)}>
              <span className="min-w-0 flex-1 truncate">Open “{holder.title}”</span>
              <Icon icon={ArrowRight01Icon} />
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
