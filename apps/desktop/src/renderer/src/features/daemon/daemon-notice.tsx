import { Alert02Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'

import { Button } from '@/components/ui/button'

import { useDaemonStatus } from './status'

function retry(): void {
  window.ferro.daemon.retry().catch((error: unknown) => {
    console.error('could not retry ferrod:', error)
  })
}

/** Shown only when ferrod can't be reached; a routine start or reconnect stays silent. */
export function DaemonNotice() {
  const status = useDaemonStatus()
  if (status.state !== 'unavailable') return null

  return (
    <div
      role="alert"
      className="fixed bottom-4 left-1/2 z-50 flex max-w-[min(560px,90vw)] -translate-x-1/2 items-center gap-3 rounded-lg bg-popover py-2 pr-2 pl-3 shadow-2xl"
    >
      <HugeiconsIcon icon={Alert02Icon} size={16} strokeWidth={1.5} className="text-attention" />
      <p className="min-w-0 flex-1">
        <span className="text-foreground">Ferro can't reach its background service.</span>{' '}
        <span className="break-words text-muted-foreground">{status.reason}</span>
      </p>
      <Button variant="secondary" size="sm" onClick={retry}>
        Try again
      </Button>
    </div>
  )
}
