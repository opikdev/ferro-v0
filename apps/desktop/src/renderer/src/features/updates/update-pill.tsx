import { Alert02Icon, Download04Icon, Refresh01Icon } from '@hugeicons/core-free-icons'

import { Icon } from '@/components/icon'

import { checkForUpdates, restartToUpdate, useUpdates } from './store'

/** Shown only while a new version downloads, waits for a restart, or failed to come. */
export function UpdatePill() {
  const status = useUpdates((state) => state.status)
  switch (status.state) {
    case 'downloading':
      return (
        <div className="flex h-7.5 items-center gap-2 px-2 text-[12px] text-muted-foreground">
          <Icon icon={Download04Icon} />
          Downloading an update · {status.percent}%
        </div>
      )
    case 'ready':
      return (
        <button
          type="button"
          onClick={restartToUpdate}
          title={`Ferro ${status.version} is ready`}
          className="flex h-7.5 items-center gap-2 rounded-md bg-progress/10 px-2 text-left text-[12.5px] text-progress outline-none hover:bg-progress/15 focus-visible:ring-1 focus-visible:ring-ring"
        >
          <Icon icon={Refresh01Icon} />
          Restart to update
        </button>
      )
    case 'failed':
      return (
        <button
          type="button"
          onClick={checkForUpdates}
          title={status.message}
          className="flex h-7.5 items-center gap-2 rounded-md px-2 text-left text-[12px] text-attention outline-none hover:bg-hover focus-visible:ring-1 focus-visible:ring-ring"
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
