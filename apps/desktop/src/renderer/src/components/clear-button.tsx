import { CancelCircleIcon } from '@hugeicons/core-free-icons'
import type { ComponentProps, MouseEvent } from 'react'

import { Icon } from '@/components/icon'
import { InputGroupButton } from '@/components/ui/input-group'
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
}: Omit<ComponentProps<'button'>, 'children' | 'color' | 'type'> & { onClear?: () => void }) {
  return (
    <InputGroupButton
      size="icon-xs"
      aria-label="Clear"
      onMouseDown={(event) => event.preventDefault()}
      {...props}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        onClick?.(event)
        onClear?.()
      }}
      className={cn(
        'size-5 flex-none rounded-full text-faint hover:bg-transparent hover:text-foreground focus-visible:text-foreground',
        className,
      )}
    >
      <Icon icon={CancelCircleIcon} size="sm" />
    </InputGroupButton>
  )
}
