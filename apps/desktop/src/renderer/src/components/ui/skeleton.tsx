import type { ComponentProps } from 'react'

import { cn } from '@/lib/utils'

/** shadcn's skeleton on Ferro's tokens. */
function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      className={cn('animate-pulse rounded-md bg-raised motion-reduce:animate-none', className)}
      {...props}
    />
  )
}

export { Skeleton }
