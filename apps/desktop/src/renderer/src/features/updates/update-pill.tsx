import { Alert02Icon, Download04Icon, Refresh01Icon } from '@hugeicons/core-free-icons'

import { Icon, IconAction } from '@/components/icon'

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
        <div
          title="A new version of Ferro is downloading"
          className="flex h-7.5 flex-col justify-center gap-1 px-2 text-[12px] text-muted-foreground"
        >
          <span className="flex items-center gap-2">
            <Icon icon={Download04Icon} />
            Downloading an update · {status.percent}%
          </span>
          <progress
            aria-label="Update downloaded"
            max={100}
            value={status.percent}
            className="h-0.5 w-full appearance-none overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-hover [&::-webkit-progress-value]:bg-progress [&::-webkit-progress-value]:transition-[width] [&::-webkit-progress-value]:duration-300"
          />
        </div>
      )
    case 'ready':
      return (
        <button
          type="button"
          onClick={restartToUpdate}
          title={RESTART_HINT}
          className="flex h-7.5 items-center gap-2 rounded-md bg-progress-tint px-2 text-left text-[12.5px] text-progress hover:brightness-125"
        >
          <Icon icon={Refresh01Icon} />
          Restart to update · {status.version}
        </button>
      )
    case 'failed':
      return (
        <button
          type="button"
          onClick={checkForUpdates}
          title={status.message}
          className="flex h-7.5 items-center gap-2 rounded-md px-2 text-left text-[12px] text-attention hover:bg-hover"
        >
          <Icon icon={Alert02Icon} />
          The update failed · Try again
        </button>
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
