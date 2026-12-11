import { CancelCircleIcon } from '@hugeicons/core-free-icons'
import type { ComponentProps, MouseEvent } from 'react'

import { Icon } from '@/components/icon'
import { cn } from '@/lib/utils'

/**
 * The circled × at the end of a search field with text in it. It keeps focus in the field, so
 * the user types again straight away. Base UI's own Clear can render it, passing its handlers.
 */
export function ClearButton({
  onClear,
  onClick,
  className,
  ...props
}: Omit<ComponentProps<'button'>, 'children'> & { onClear?: () => void }) {
  return (
    <button
      type="button"
      aria-label="Clear"
      onMouseDown={(event) => event.preventDefault()}
      {...props}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        onClick?.(event)
        onClear?.()
      }}
      className={cn(
        'flex size-5 flex-none items-center justify-center rounded-full text-faint transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:outline-none',
        className,
      )}
    >
      <Icon icon={CancelCircleIcon} size="sm" />
    </button>
  )
}
