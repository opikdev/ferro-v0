import type { Thread } from '@ferro/protocol'
import { Globe02Icon, PlayIcon } from '@hugeicons/core-free-icons'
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

/**
 * A Browser card's body: a page, which is the thread's dev server once it runs. Until a page
 * is open, it says where the dev server is and offers to start it.
 */
export function PreviewView({ thread }: { thread: Thread }) {
  const server = useTerminal(thread.id, 'devServer') ?? null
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
  const running = server !== null && !isEnded(server)
  const url = running ? (server.urls[0] ?? null) : null

  const empty =
    server?.state === 'crashed' ? (
      <Quiet
        icon={Globe02Icon}
        title={
          server.exitCode === null
            ? 'The dev server crashed'
            : `The dev server crashed with code ${server.exitCode}`
        }
        hint={failure ?? 'Its output says why. Or type an address above to open any site.'}
      >
        {showLog}
        <Button onClick={() => void start()}>Restart</Button>
      </Quiet>
    ) : running ? (
      <Quiet
        icon={Globe02Icon}
        title="Waiting for the dev server"
        hint="Its page opens here once it prints its address. Or type an address above."
      >
        {showLog}
      </Quiet>
    ) : (
      <Quiet
        icon={Globe02Icon}
        title="Open a page"
        hint={failure ?? 'Type an address above, or start the dev server to see this thread’s app.'}
      >
        <Button onClick={() => void start()}>
          <Icon icon={PlayIcon} />
          Start the dev server
        </Button>
      </Quiet>
    )

  return <Browser thread={thread} server={server} url={url} empty={empty} />
}
