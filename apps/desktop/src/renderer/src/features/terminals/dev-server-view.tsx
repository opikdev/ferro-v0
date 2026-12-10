import type { Terminal, Thread } from '@ferro/protocol'
import { LinkSquare02Icon, PlayIcon, Refresh01Icon, StopIcon } from '@hugeicons/core-free-icons'

import { IconAction } from '@/components/icon'
import { cn } from '@/lib/utils'

import { closeTerminal, openTerminal } from './store'
import { TerminalScreen } from './terminal-screen'
import { useStartedTerminal } from './use-start'

/** A Dev server card's body: the project's dev script, running on its own port. */
export function DevServerView({ thread }: { thread: Thread }) {
  const { terminal, failure, start } = useStartedTerminal(thread, 'devServer')

  const restart = async (running: Terminal) => {
    await closeTerminal(running.id)
    await openTerminal(thread.id, 'devServer')
  }

  return (
    <div role="tabpanel" className="flex min-h-0 flex-1 flex-col">
      {failure && (
        <div className="grid flex-1 place-items-center p-5 text-center">
          <div className="flex max-w-64 flex-col gap-1">
            <p className="text-subtle-foreground">{failure}</p>
            <p className="text-muted-foreground">
              Add a dev script to package.json to run it here.
            </p>
          </div>
        </div>
      )}
      {terminal && (
        <>
          <div className="flex h-8 flex-none items-center gap-2 px-3.5 text-[12.5px]">
            <span
              className={cn(
                'size-1.5 flex-none rounded-full',
                terminal.ended ? 'bg-muted-foreground' : 'bg-primary',
              )}
            />
            <span className="truncate font-mono text-[12px] tracking-normal text-subtle-foreground">
              {terminal.command}
            </span>
            {terminal.url && !terminal.ended && (
              <a
                href={terminal.url}
                target="_blank"
                rel="noreferrer"
                className="truncate text-info outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring"
              >
                {terminal.url}
              </a>
            )}
            {terminal.ended && (
              <span className="text-muted-foreground">{endedLabel(terminal)}</span>
            )}
            <span className="flex-1" />
            {terminal.ended ? (
              <IconAction
                icon={PlayIcon}
                label="Start the dev server"
                onClick={() => void start()}
              />
            ) : (
              <>
                {terminal.url && (
                  <IconAction
                    icon={LinkSquare02Icon}
                    label="Open in your browser"
                    onClick={() => window.open(terminal.url ?? '')}
                  />
                )}
                <IconAction
                  icon={Refresh01Icon}
                  label="Restart"
                  onClick={() => void restart(terminal)}
                />
                <IconAction
                  icon={StopIcon}
                  label="Stop"
                  onClick={() => void closeTerminal(terminal.id)}
                />
              </>
            )}
          </div>
          <TerminalScreen key={terminal.id} terminal={terminal} />
        </>
      )}
    </div>
  )
}

function endedLabel(terminal: Terminal): string {
  if (terminal.exitCode === null) return 'Stopped'
  return terminal.exitCode === 0 ? 'Exited' : `Exited with code ${terminal.exitCode}`
}
