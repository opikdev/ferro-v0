import { Alert02Icon } from '@hugeicons/core-free-icons'
import { useState } from 'react'

import { Icon } from '@/components/icon'
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'

import { useDaemonStatus } from './status'

function retry(): void {
  window.ferro.daemon.retry().catch((error: unknown) => {
    console.error('could not retry ferrod:', error)
  })
}

/**
 * Above the cards while ferrod can't be reached; a routine start or reconnect stays silent. The
 * reason is often a long path or errno, so it waits behind Details.
 */
export function DaemonNotice() {
  const status = useDaemonStatus()
  const [details, setDetails] = useState(false)
  if (status.state !== 'unavailable') return null

  return (
    <Alert className="z-alert mb-1.5 has-data-[slot=alert-action]:pr-2.5">
      <Icon icon={Alert02Icon} size="md" className="text-attention" />
      <div className="min-w-0">
        <AlertTitle>Ferro can’t reach its background service</AlertTitle>
        <AlertDescription>
          {details
            ? status.reason
            : 'It tries again every few seconds. Your threads keep their place.'}
        </AlertDescription>
      </div>
      <AlertAction className="static flex items-center gap-1.5 self-center">
        {details ? (
          <Button variant="ghost" onClick={() => void window.ferro.copyText(status.reason)}>
            Copy details
          </Button>
        ) : (
          <Button variant="ghost" onClick={() => setDetails(true)}>
            Details
          </Button>
        )}
        <Button variant="secondary" onClick={retry}>
          Try again
        </Button>
      </AlertAction>
    </Alert>
  )
}
