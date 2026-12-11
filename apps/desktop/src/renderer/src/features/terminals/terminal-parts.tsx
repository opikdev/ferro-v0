import { MoreHorizontalIcon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import type { ReactNode, RefObject } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

import type { TerminalScreenHandle } from './terminal-screen'

/** A card's message in place of a terminal: why there is none, and what to do. */
export function Quiet({
  icon,
  title,
  hint,
  children,
}: {
  icon: IconSvgElement
  title: string
  hint: string
  children?: ReactNode
}) {
  return (
    <div className="grid flex-1 place-items-center p-5 text-center">
      <div className="flex max-w-72 flex-col items-center gap-1">
        <Icon icon={icon} className="mb-1.5 text-muted-foreground" />
        <p className="text-subtle-foreground">{title}</p>
        <p className="text-muted-foreground">{hint}</p>
        {children && <div className="mt-2.5 flex gap-2">{children}</div>}
      </div>
    </div>
  )
}

/** One line over the bottom of an ended terminal: how it ended, and what to do next. */
export function EndedBanner({ children, actions }: { children: ReactNode; actions: ReactNode }) {
  return (
    <div className="mx-2 mb-2 flex flex-none animate-in items-center gap-2 rounded-lg bg-raised py-1.5 pr-1.5 pl-3 text-[12.5px] text-subtle-foreground duration-150 fade-in-0 slide-in-from-bottom-2">
      <span className="min-w-0 flex-1">{children}</span>
      {actions}
    </div>
  )
}

/** The header's ⋯ menu: what any terminal's output offers, after the card's own items. */
export function OutputMenu({
  screen,
  children,
}: {
  screen: RefObject<TerminalScreenHandle | null>
  children?: ReactNode
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon" aria-label="More terminal actions" />}
      >
        <Icon icon={MoreHorizontalIcon} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {children && (
          <>
            {children}
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem onClick={() => screen.current?.find()}>
          Find
          <DropdownMenuShortcut>⌘F</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => screen.current?.clear()}>
          Clear
          <DropdownMenuShortcut>⌘K</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => void window.ferro.copyText(screen.current?.text() ?? '')}>
          Copy all output
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** A card header's row: identity on the left, actions on the right. */
export function TerminalHeader({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex h-8 flex-none items-center gap-2 px-3 text-[12.5px]', className)}>
      {children}
    </div>
  )
}

/** `~/…/worktrees/acme` for a long path under the home folder; the whole path is the title. */
export function shortPath(path: string): string {
  const home = path.replace(/^\/Users\/[^/]+(?=\/|$)/, '~')
  const parts = home.split('/')
  return parts.length > 4 ? [parts[0], '…', ...parts.slice(-2)].join('/') : home
}
