import { Loading03Icon, Tick02Icon } from '@hugeicons/core-free-icons'

import { Icon, type IconSize } from '@/components/icon'
import { cn } from '@/lib/utils'

import type { Column } from './progress'

/** A piece of work's column as a mark: a dashed ring, a spinner, an amber dot or a tick. */
export function StatusIcon({
  column,
  size,
  className,
}: {
  column: Column
  size?: IconSize | undefined
  className?: string
}) {
  switch (column) {
    case 'drafts':
      return (
        <span
          aria-hidden
          className={cn(
            'size-2.5 rounded-full border-[1.5px] border-dashed border-muted-foreground',
            className,
          )}
        />
      )
    case 'working':
      return (
        <Icon
          icon={Loading03Icon}
          size={size}
          className={cn('animate-spin text-subtle-foreground', className)}
        />
      )
    case 'needsYou':
      return <span aria-hidden className={cn('size-1.75 rounded-full bg-attention', className)} />
    case 'done':
      return <Icon icon={Tick02Icon} size={size} className={cn('text-merged', className)} />
  }
}
