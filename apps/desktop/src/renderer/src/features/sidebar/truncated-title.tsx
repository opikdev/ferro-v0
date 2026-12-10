import { useState } from 'react'

import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

/** Titles can be a whole first prompt; whitespace collapses so it reads as one line. */
export function oneLine(title: string): string {
  return title.replaceAll(/\s+/gu, ' ').trim()
}

/** The full title shows in a tooltip only when the row cuts it short. */
export function TruncatedTitle({
  title,
  onDoubleClick,
  className,
}: {
  title: string
  onDoubleClick: () => void
  className?: string
}) {
  const [cut, setCut] = useState(false)
  const text = oneLine(title)
  return (
    <Tooltip disabled={!cut}>
      <TooltipTrigger
        delay={600}
        render={
          <span
            onPointerEnter={(event) =>
              setCut(event.currentTarget.scrollWidth > event.currentTarget.clientWidth)
            }
            onDoubleClick={onDoubleClick}
            className={cn('truncate leading-4.5', className)}
          />
        }
      >
        {text}
      </TooltipTrigger>
      <TooltipContent className="max-w-80">{text}</TooltipContent>
    </Tooltip>
  )
}
