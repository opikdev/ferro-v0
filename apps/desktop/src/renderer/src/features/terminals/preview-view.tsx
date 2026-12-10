import type { Thread } from '@ferro/protocol'
import { BrowserIcon, LinkSquare02Icon, PlayIcon, Refresh01Icon } from '@hugeicons/core-free-icons'
import { useEffect, useState } from 'react'

import { Icon, IconAction } from '@/components/icon'

import { loadTerminals, openTerminal, useTerminal } from './store'

/** A Preview card's body: the thread's dev server, as a page. */
export function PreviewView({ thread }: { thread: Thread }) {
  const server = useTerminal(thread.id, 'devServer')
  const running = server && !server.ended ? server : undefined
  const [reloads, setReloads] = useState(0)
  const [failure, setFailure] = useState<string | null>(null)

  useEffect(() => {
    loadTerminals(thread.id).catch((error: unknown) => console.error(error))
  }, [thread.id])

  const start = async () => {
    setFailure(null)
    try {
      await openTerminal(thread.id, 'devServer')
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
    }
  }

  if (!running?.url) {
    return (
      <div role="tabpanel" className="grid flex-1 place-items-center p-5 text-center">
        <div className="flex max-w-64 flex-col items-center gap-1">
          <Icon icon={BrowserIcon} className="mb-1.5 text-muted-foreground" />
          <p className="text-subtle-foreground">
            {running ? 'Waiting for the dev server' : 'The dev server isn’t running'}
          </p>
          <p className="text-muted-foreground">
            {failure ??
              (running
                ? 'The page shows here once it prints its address.'
                : 'Start it to see this thread’s app here.')}
          </p>
          {!running && !failure && (
            <button
              type="button"
              onClick={() => void start()}
              className="mt-2.5 inline-flex h-7.5 items-center gap-1.5 rounded-md bg-raised px-3 text-[12.5px] text-foreground outline-none hover:bg-hover focus-visible:ring-1 focus-visible:ring-ring"
            >
              <Icon icon={PlayIcon} />
              Start the dev server
            </button>
          )}
        </div>
      </div>
    )
  }

  const { url } = running
  return (
    <div role="tabpanel" className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-8 flex-none items-center gap-1 px-2 text-[12.5px]">
        <IconAction icon={Refresh01Icon} label="Reload" onClick={() => setReloads((n) => n + 1)} />
        <span className="min-w-0 flex-1 truncate rounded-md bg-raised px-2.5 py-1 font-mono text-[12px] tracking-normal text-subtle-foreground">
          {url}
        </span>
        <IconAction
          icon={LinkSquare02Icon}
          label="Open in your browser"
          onClick={() => window.open(url)}
        />
      </div>
      <iframe
        key={reloads}
        title="Preview"
        src={url}
        // The app runs on its own localhost port, so keeping its origin, which its storage and
        // cookies need, still leaves Ferro out of its reach.
        // oxlint-disable-next-line react/iframe-missing-sandbox
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
        className="min-h-0 flex-1 border-0 bg-white"
      />
    </div>
  )
}
