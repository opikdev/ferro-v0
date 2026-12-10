import type { Thread } from '@ferro/protocol'
import { ArchiveArrowUpIcon, Delete02Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { unarchiveThreads } from '@/features/threads/manage'
import { useNow } from '@/features/threads/now'
import { ProjectTile } from '@/features/threads/project-tile'
import { openThread, projectOf, useThreads } from '@/features/threads/store'
import { cn } from '@/lib/utils'

import { askDelete } from './act'
import { SIDEBAR_CARD } from './card'
import { showView, useSidebarUi } from './store'
import { oneLine } from './truncated-title'

const DAY_MS = 24 * 60 * 60 * 1000
const WEEK_DAYS = 7

/** When a thread was put away, as the archive groups it. */
function bucketOf(archivedAt: number, now: number): string {
  const today = new Date(now).setHours(0, 0, 0, 0)
  if (archivedAt >= today) return 'Today'
  if (archivedAt >= today - DAY_MS) return 'Yesterday'
  if (archivedAt >= today - WEEK_DAYS * DAY_MS) return 'Previous 7 days'
  return 'Older'
}

async function restore(thread: Thread): Promise<void> {
  const [restored] = await unarchiveThreads([thread.id])
  if (!restored) return
  showView('active')
  openThread(restored.id)
}

/** Threads the user put away: they come back with Restore, or go for good with Delete. */
export function ArchivedList() {
  const archived = useSidebarUi((ui) => ui.archived)
  const projects = useThreads((state) => state.projects)
  const now = useNow()
  const buckets = Map.groupBy(archived ?? [], (thread) => bucketOf(thread.archivedAt ?? 0, now))

  return (
    <ScrollArea fade className={cn(SIDEBAR_CARD, 'flex-[0_1_auto]')}>
      <div className="p-1.5">
        <p className="flex items-center gap-1 px-2 pb-1 text-[12px] text-faint">
          Archived
          <span aria-hidden>·</span>
          <Button variant="link" size="inline" onClick={() => showView('active')}>
            Back to threads
          </Button>
        </p>
        {[...buckets].map(([bucket, threads]) => (
          <SidebarGroup key={bucket} className="mt-2.5 first:mt-0">
            <SidebarGroupLabel>{bucket}</SidebarGroupLabel>
            <SidebarMenu aria-label={bucket}>
              {threads.map((thread) => {
                const project = projectOf(projects, thread.project)
                return (
                  <SidebarMenuItem key={thread.id}>
                    <SidebarMenuButton
                      data-row={thread.id}
                      onDoubleClick={() => void restore(thread)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') void restore(thread)
                      }}
                      className="py-1.75 text-subtle-foreground"
                    >
                      {project && <ProjectTile project={project} />}
                      <span className="truncate leading-4.5 group-hover/menu-item:pr-12 group-has-focus-visible/menu-item:pr-12">
                        {oneLine(thread.title)}
                      </span>
                    </SidebarMenuButton>
                    <ArchivedAction
                      icon={Delete02Icon}
                      label="Delete…"
                      onClick={() => askDelete([thread.id])}
                    />
                    <ArchivedAction
                      icon={ArchiveArrowUpIcon}
                      label="Restore"
                      onClick={() => void restore(thread)}
                      right={RESTORE_RIGHT_PX}
                    />
                  </SidebarMenuItem>
                )
              })}
            </SidebarMenu>
          </SidebarGroup>
        ))}
      </div>
    </ScrollArea>
  )
}

/** Delete sits at the row's edge and Restore to its left. */
const RESTORE_RIGHT_PX = 30

function ArchivedAction({
  icon,
  label,
  onClick,
  right,
}: {
  icon: IconSvgElement
  label: string
  onClick: () => void
  right?: number
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <SidebarMenuAction
            showOnHover
            aria-label={label}
            onClick={onClick}
            style={right === undefined ? undefined : { right }}
          />
        }
      >
        <Icon icon={icon} />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}
