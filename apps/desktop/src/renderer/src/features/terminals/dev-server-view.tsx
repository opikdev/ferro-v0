import type { Terminal, TerminalState, Thread } from '@ferro/protocol'
import {
  Globe02Icon,
  LinkSquare02Icon,
  PlayIcon,
  Refresh01Icon,
  ServerStack01Icon,
  StopIcon,
} from '@hugeicons/core-free-icons'
import { type MouseEvent, useRef, useState } from 'react'

import { Icon, IconAction } from '@/components/icon'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { Item, ItemActions, ItemContent, ItemTitle } from '@/components/ui/item'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useLayout } from '@/features/layout/store'
import { usePlaceCommand } from '@/features/layout/use-place-command'
import { cn } from '@/lib/utils'

import { askAboutOutput, lastLines } from './ask'
import { isEnded, restartTerminal, stopTerminal } from './store'
import { EndedBanner, OutputMenu, Quiet, TerminalHeader } from './terminal-parts'
import { TerminalScreen, type TerminalScreenHandle } from './terminal-screen'
import { useStartedTerminal } from './use-start'

/** How ferrod's error starts when the project names no dev server command. */
const NO_COMMAND = 'Ferro found no dev server command'

const STATE_LABEL: Record<TerminalState, string> = {
  starting: 'Starting…',
  running: 'Running',
  stopped: 'Stopped',
  exited: 'Exited',
  crashed: 'Crashed',
}

/** A Dev server card's body: the project's dev server, running on the thread's own port. */
export function DevServerView({ thread }: { thread: Thread }) {
  const { terminal, failure, start } = useStartedTerminal(thread, 'devServer')
  const root = useRef<HTMLDivElement>(null)
  const screen = useRef<TerminalScreenHandle>(null)
  const [restarting, setRestarting] = useState(false)
  const running = terminal !== undefined && !isEnded(terminal)
  const restart = async (server: Terminal) => {
    setRestarting(true)
    try {
      await restartTerminal(server.id)
    } catch {
      await start()
    } finally {
      setRestarting(false)
    }
  }
  usePlaceCommand('find', root, () => screen.current?.find())
  usePlaceCommand(
    'refresh',
    root,
    () => terminal && void restart(terminal),
    () => running,
  )
  const askAboutCrash = (server: Terminal) =>
    askAboutOutput(
      thread.id,
      `The dev server (\`${server.command}\`) crashed with code ${server.exitCode ?? 'unknown'}:`,
      lastLines(screen.current?.text() ?? ''),
    )

  if (!terminal) {
    return (
      <div ref={root} role="tabpanel" className="flex min-h-0 flex-1 flex-col">
        {failure ? (
          <Quiet
            icon={ServerStack01Icon}
            {...(failure.startsWith(NO_COMMAND)
              ? {
                  title: 'No dev server command',
                  hint: 'Add dev = "…" to .ferro/project.toml, or a dev or start script to package.json.',
                }
              : { title: 'Couldn’t start the dev server', hint: failure })}
          >
            <Button variant="secondary" onClick={() => void start()}>
              Try again
            </Button>
          </Quiet>
        ) : (
          <Quiet
            icon={ServerStack01Icon}
            title="Starting the dev server"
            hint="It runs on a port of its own for this thread."
          />
        )}
      </div>
    )
  }

  const [first] = terminal.urls
  // localhost and 127.0.0.1 on one port are one server; other ports are others, like an API.
  const more = terminal.urls.filter(
    (url, index, all) =>
      portOf(url) !== portOf(first ?? '') &&
      all.findIndex((other) => portOf(other) === portOf(url)) === index,
  )
  return (
    <div ref={root} role="tabpanel" className="flex min-h-0 flex-1 flex-col">
      <TerminalHeader>
        <StateChip state={restarting ? 'starting' : terminal.state} restarting={restarting} />
        <span
          title={terminal.command}
          className="min-w-0 truncate font-mono text-[12px] tracking-normal text-subtle-foreground"
        >
          {terminal.command}
        </span>
        {running && first && <AddressChip url={first} own={portOf(first) === terminal.port} />}
        {running && more.length > 0 && <MoreAddresses urls={more} />}
        <span className="flex-1" />
        {running && first && (
          <IconAction
            icon={Globe02Icon}
            label="Open in Browser"
            onClick={() => useLayout.getState().show('preview')}
          />
        )}
        {running && (
          <>
            <IconAction
              icon={Refresh01Icon}
              label="Restart"
              command="refresh"
              onClick={() => void restart(terminal)}
            />
            <IconAction
              icon={StopIcon}
              label="Stop"
              onClick={() => void stopTerminal(terminal.id)}
            />
          </>
        )}
        <OutputMenu screen={screen}>
          {running && first && (
            <>
              <DropdownMenuItem onClick={() => window.open(first)}>
                Open in default browser
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => void window.ferro.copyText(first)}>
                Copy address
              </DropdownMenuItem>
            </>
          )}
        </OutputMenu>
      </TerminalHeader>
      <TerminalScreen
        key={`${terminal.id}:${terminal.startedAt}`}
        handle={screen}
        thread={thread}
        terminal={terminal}
      />
      {!running && (
        <EndedBanner
          actions={
            <>
              {terminal.state === 'crashed' && (
                <Button variant="ghost" size="pick" onClick={() => askAboutCrash(terminal)}>
                  Ask about the error
                </Button>
              )}
              <Button variant="ghost" size="pick" onClick={() => void restart(terminal)}>
                <Icon icon={PlayIcon} />
                {terminal.state === 'crashed' ? 'Restart' : 'Start'}
              </Button>
            </>
          }
        >
          {endedLine(terminal)}
        </EndedBanner>
      )}
    </div>
  )
}

function StateChip({ state, restarting }: { state: TerminalState; restarting: boolean }) {
  return (
    <Badge
      variant="ghost"
      className="h-auto flex-none gap-1.5 overflow-visible rounded-none p-0 text-[length:inherit] text-subtle-foreground hover:bg-transparent hover:text-subtle-foreground"
    >
      <span
        className={cn(
          'size-1.5 rounded-full',
          state === 'running' && 'bg-primary',
          state === 'crashed' && 'bg-destructive',
          (state === 'stopped' || state === 'exited') && 'bg-muted-foreground',
          state === 'starting' && 'animate-pulse bg-muted-foreground motion-reduce:animate-none',
        )}
      />
      {restarting ? 'Restarting…' : STATE_LABEL[state]}
    </Badge>
  )
}

/** The address it serves; a click shows it in Browser, ⇧-click in the default browser. */
function AddressChip({ url, own }: { url: string; own: boolean }) {
  const open = (event: MouseEvent) => {
    if (event.shiftKey) window.open(url)
    else useLayout.getState().show('preview')
  }
  const chip = (
    <Badge
      // oxlint-disable-next-line jsx-a11y/control-has-associated-label -- The kit part renders the content into this button.
      render={<button type="button" />}
      onClick={open}
      className="h-5 rounded-md px-1.5 font-mono text-[11.5px] tracking-normal text-info hover:bg-hover"
    >
      :{portOf(url) ?? url}
    </Badge>
  )
  if (!own) return chip
  return (
    <Tooltip>
      <TooltipTrigger render={chip} />
      <TooltipContent>Ferro gave this thread its own port, so servers don’t clash.</TooltipContent>
    </Tooltip>
  )
}

/** The other addresses it printed, such as an API next to the app. */
function MoreAddresses({ urls }: { urls: readonly string[] }) {
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Badge
            // oxlint-disable-next-line jsx-a11y/control-has-associated-label -- The kit part renders the content into this button.
            render={<button type="button" />}
            aria-label={`${urls.length} more ${urls.length === 1 ? 'address' : 'addresses'}`}
            className="h-5 rounded-md px-1.5 text-[11.5px] text-muted-foreground hover:bg-hover hover:text-foreground"
          />
        }
      >
        +{urls.length}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-1">
        {urls.map((url) => (
          <Item
            key={url}
            size="xs"
            className="flex-nowrap gap-1 rounded-md border-0 py-0.5 pr-0.5 pl-2"
          >
            <ItemContent className="min-w-0 flex-1">
              <ItemTitle className="block w-auto truncate font-mono text-[12px] font-normal tracking-normal">
                {url}
              </ItemTitle>
            </ItemContent>
            <ItemActions className="gap-0">
              <IconAction
                icon={LinkSquare02Icon}
                label="Open in default browser"
                onClick={() => window.open(url)}
              />
            </ItemActions>
          </Item>
        ))}
      </PopoverContent>
    </Popover>
  )
}

function endedLine(server: Terminal): string {
  switch (server.state) {
    case 'crashed':
      return server.exitCode === null ? 'It crashed.' : `Crashed with code ${server.exitCode}.`
    case 'exited':
      return 'It exited on its own.'
    case 'stopped':
      return 'Stopped.'
    case 'starting':
    case 'running':
      return ''
  }
}

function portOf(url: string): number | null {
  try {
    const port = new URL(url).port
    return port === '' ? null : Number(port)
  } catch {
    return null
  }
}
