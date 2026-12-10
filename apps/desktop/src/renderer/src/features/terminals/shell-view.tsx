import type { Thread } from '@ferro/protocol'
import { CommandLineIcon } from '@hugeicons/core-free-icons'

import { Icon } from '@/components/icon'

import { TerminalScreen } from './terminal-screen'
import { useStartedTerminal } from './use-start'

/** A Shell card's body: the user's shell in the thread's worktree. */
export function ShellView({ thread }: { thread: Thread }) {
  const { terminal, failure, start } = useStartedTerminal(thread, 'shell')

  return (
    <div role="tabpanel" className="flex min-h-0 flex-1 flex-col">
      {failure && <p className="py-6 text-center text-muted-foreground">{failure}</p>}
      {terminal && <TerminalScreen key={terminal.id} terminal={terminal} />}
      {terminal?.ended && (
        <div className="flex flex-none items-center gap-2 border-t border-border px-3.5 py-2 text-[12.5px] text-muted-foreground">
          <span className="flex-1">The shell ended.</span>
          <button
            type="button"
            onClick={() => void start()}
            className="inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-subtle-foreground outline-none hover:bg-hover hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
          >
            <Icon icon={CommandLineIcon} />
            Start a new shell
          </button>
        </div>
      )}
    </div>
  )
}
