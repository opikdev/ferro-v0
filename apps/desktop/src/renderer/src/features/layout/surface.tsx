import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

/**
 * The darker well a card's non-prose content sits in, inset from the card's edges, as the
 * prototype's terminal. Kinds render inside it rather than painting flat on the card.
 */
export function Surface({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'mx-2 mb-2 flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg bg-background',
        className,
      )}
    >
      {children}
    </div>
  )
}
