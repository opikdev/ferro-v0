import type { Thread } from '@ferro/protocol'
import { BrowserIcon, PlayIcon } from '@hugeicons/core-free-icons'
import { useEffect, useState } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { useLayout } from '@/features/layout/store'
import {
  isEnded,
  loadTerminals,
  openTerminal,
  restartTerminal,
  useTerminal,
} from '@/features/terminals/store'
import { Quiet } from '@/features/terminals/terminal-parts'

import { Browser } from './browser'

/** A Preview card's body: the thread's dev server, as a page. */
export function PreviewView({ thread }: { thread: Thread }) {
  const server = useTerminal(thread.id, 'devServer')
  const [failure, setFailure] = useState<string | null>(null)

  useEffect(() => {
    loadTerminals(thread.id).catch((error: unknown) => console.error(error))
  }, [thread.id])

  const start = async () => {
    setFailure(null)
    try {
      if (server) await restartTerminal(server.id)
      else await openTerminal(thread.id, 'devServer')
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
    }
  }
  const showLog = (
    <Button variant="secondary" onClick={() => useLayout.getState().show('devServer')}>
      Show the dev server
    </Button>
  )
  const url = server && !isEnded(server) ? server.urls[0] : undefined

  if (server && url) return <Browser thread={thread} server={server} url={url} />
  return (
    <div role="tabpanel" className="flex min-h-0 flex-1 flex-col">
      {server?.state === 'crashed' ? (
        <Quiet
          icon={BrowserIcon}
          title={
            server.exitCode === null
              ? 'The dev server crashed'
              : `The dev server crashed with code ${server.exitCode}`
          }
          hint={failure ?? 'Its output says why.'}
        >
          {showLog}
          <Button onClick={() => void start()}>Restart</Button>
        </Quiet>
      ) : server && !isEnded(server) ? (
        <Quiet
          icon={BrowserIcon}
          title="Waiting for the dev server"
          hint="The page shows here once it prints its address."
        >
          {showLog}
        </Quiet>
      ) : (
        <Quiet
          icon={BrowserIcon}
          title="The dev server isn’t running"
          hint={failure ?? 'Start it to see this thread’s app here.'}
        >
          <Button onClick={() => void start()}>
            <Icon icon={PlayIcon} />
            Start the dev server
          </Button>
        </Quiet>
      )}
    </div>
  )
}
