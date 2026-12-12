import { Alert02Icon, Download04Icon, Refresh01Icon } from '@hugeicons/core-free-icons'

import { Icon, IconAction } from '@/components/icon'
import { Progress } from '@/components/ui/progress'
import { SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

import type { UpdateStatus } from '../../../../shared/api'
import { checkForUpdates, restartToUpdate, useUpdates } from './store'

/** Agents run in ferrod, so a restart doesn't stop them; worth saying where the user decides. */
const RESTART_HINT = 'Agents keep running while Ferro restarts'

/** Shown only while a new version downloads, waits for a restart, or failed to come. */
export function UpdatePill() {
  const status = useUpdates((state) => state.status)
  switch (status.state) {
    case 'downloading':
      return (
        <SidebarMenuItem>
          <Tooltip>
            <TooltipTrigger
              render={
                <div className="flex h-7.5 flex-col justify-center gap-1 px-2 text-[12px] text-muted-foreground" />
              }
            >
              <span className="flex items-center gap-2">
                <Icon icon={Download04Icon} />
                Downloading an update · {status.percent}%
              </span>
              <Progress
                aria-label="Update downloaded"
                value={status.percent}
                className="gap-0 [&_[data-slot=progress-indicator]]:bg-progress [&_[data-slot=progress-indicator]]:duration-300 [&_[data-slot=progress-track]]:h-0.5 [&_[data-slot=progress-track]]:bg-hover"
              />
            </TooltipTrigger>
            <TooltipContent>A new version of Ferro is downloading</TooltipContent>
          </Tooltip>
        </SidebarMenuItem>
      )
    case 'ready':
      return (
        <SidebarMenuItem>
          <Tooltip>
            <TooltipTrigger
              render={
                <SidebarMenuButton
                  onClick={restartToUpdate}
                  className="h-7.5 bg-progress-tint text-[12.5px] text-progress hover:bg-progress-tint hover:brightness-125"
                />
              }
            >
              <Icon icon={Refresh01Icon} />
              Restart to update · {status.version}
            </TooltipTrigger>
            <TooltipContent>{RESTART_HINT}</TooltipContent>
          </Tooltip>
        </SidebarMenuItem>
      )
    case 'failed':
      return (
        <SidebarMenuItem>
          <Tooltip>
            <TooltipTrigger
              render={
                <SidebarMenuButton
                  onClick={checkForUpdates}
                  className="h-7.5 text-[12px] text-attention"
                />
              }
            >
              <Icon icon={Alert02Icon} />
              The update failed · Try again
            </TooltipTrigger>
            <TooltipContent>{status.message}</TooltipContent>
          </Tooltip>
        </SidebarMenuItem>
      )
    case 'off':
    case 'idle':
    case 'checking':
      return null
  }
}

/** The pill as an icon, beside the sidebar toggle while the sidebar is away. */
export function UpdateAction({ status }: { status: UpdateStatus }) {
  if (status.state === 'ready')
    return (
      <IconAction
        icon={Refresh01Icon}
        label={`Restart to update · ${status.version}. ${RESTART_HINT}.`}
        onClick={restartToUpdate}
        className="text-progress hover:text-progress"
      />
    )
  if (status.state === 'failed')
    return (
      <IconAction
        icon={Alert02Icon}
        label="The update failed · Try again"
        onClick={checkForUpdates}
        className="text-attention hover:text-attention"
      />
    )
  return null
}
