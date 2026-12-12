import type { Terminal, Thread } from '@ferro/protocol'
import { CommandLineIcon, GitBranchIcon, Refresh01Icon } from '@hugeicons/core-free-icons'
import { useRef, useState } from 'react'

import { Icon, IconAction } from '@/components/icon'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { usePlaceCommand } from '@/features/layout/use-place-command'

import { isEnded, restartTerminal } from './store'
import { EndedBanner, OutputMenu, Quiet, shortPath, TerminalHeader } from './terminal-parts'
import { TerminalScreen, type TerminalScreenHandle } from './terminal-screen'
import { useStartedTerminal } from './use-start'

/** A Terminal card's body: the user's shell in the thread's worktree. */
export function ShellView({ thread }: { thread: Thread }) {
  const { terminal, failure, start } = useStartedTerminal(thread, 'shell')
  const root = useRef<HTMLDivElement>(null)
  const screen = useRef<TerminalScreenHandle>(null)
  const [confirming, setConfirming] = useState(false)
  usePlaceCommand('find', root, () => screen.current?.find())

  const restart = (shell: Terminal) => {
    setConfirming(false)
    restartTerminal(shell.id).catch(() => start())
  }
  const { path, branch } = thread.worktree

  return (
    <div ref={root} role="tabpanel" className="flex min-h-0 flex-1 flex-col">
      <TerminalHeader>
        <Icon icon={CommandLineIcon} className="text-muted-foreground" />
        <span
          title={path}
          className="min-w-0 truncate font-mono text-[12px] tracking-normal text-subtle-foreground"
        >
          {shortPath(path)}
        </span>
        {branch !== '' && (
          <Badge
            variant="secondary"
            className="h-5 min-w-0 flex-none gap-1 rounded-md bg-raised px-1.5 font-mono text-[11.5px] tracking-normal text-muted-foreground [&>svg]:size-3!"
          >
            <Icon icon={GitBranchIcon} size="xs" />
            <span className="max-w-40 truncate">{branch}</span>
          </Badge>
        )}
        <span className="flex-1" />
        {terminal && !isEnded(terminal) && (
          <IconAction
            icon={Refresh01Icon}
            label="Restart the terminal"
            onClick={() => (terminal.busy ? setConfirming(true) : restart(terminal))}
          />
        )}
        {terminal && <OutputMenu screen={screen} />}
      </TerminalHeader>
      {failure && (
        <Quiet icon={CommandLineIcon} title="Couldn’t start the terminal" hint={failure}>
          <Button variant="secondary" onClick={() => void start()}>
            Try again
          </Button>
        </Quiet>
      )}
      {terminal && (
        <TerminalScreen
          // A restart is a new program in the same terminal, so the screen starts over.
          key={`${terminal.id}:${terminal.startedAt}`}
          handle={screen}
          thread={thread}
          terminal={terminal}
        />
      )}
      {terminal && isEnded(terminal) && (
        <EndedBanner
          actions={
            <Button variant="ghost" size="pick" onClick={() => restart(terminal)}>
              <Icon icon={CommandLineIcon} />
              Start a new shell
            </Button>
          }
        >
          {terminal.exitCode === null || terminal.exitCode === 0
            ? 'The terminal exited.'
            : `The terminal exited with code ${terminal.exitCode}.`}
        </EndedBanner>
      )}
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Restart the terminal?</AlertDialogTitle>
            <AlertDialogDescription>
              A command is still running in it, and restarting stops it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => terminal && restart(terminal)}>
              Restart shell
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
