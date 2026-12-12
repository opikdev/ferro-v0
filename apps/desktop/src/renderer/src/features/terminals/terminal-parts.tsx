import { MoreHorizontalIcon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import type { ReactNode, RefObject } from 'react'

import { Icon } from '@/components/icon'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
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
    <Empty className="gap-3.5 text-wrap">
      <EmptyHeader className="max-w-72">
        <EmptyMedia className="text-muted-foreground">
          <Icon icon={icon} />
        </EmptyMedia>
        <EmptyTitle className="text-subtle-foreground">{title}</EmptyTitle>
        <EmptyDescription className="text-[13px]">{hint}</EmptyDescription>
      </EmptyHeader>
      {children && <EmptyContent className="flex-none gap-2">{children}</EmptyContent>}
    </Empty>
  )
}

/** One line over the bottom of an ended terminal: how it ended, and what to do next. */
export function EndedBanner({ children, actions }: { children: ReactNode; actions: ReactNode }) {
  return (
    <Alert className="mx-2 mb-2 w-auto flex-none animate-in grid-cols-[1fr_auto] items-center gap-2 rounded-lg border-0 py-1.5 pr-1.5 pl-3 shadow-none duration-150 fade-in-0 slide-in-from-bottom-2">
      <AlertDescription className="min-w-0 text-subtle-foreground">{children}</AlertDescription>
      <div className="flex items-center gap-2">{actions}</div>
    </Alert>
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
