import { CancelCircleIcon } from '@hugeicons/core-free-icons'

import { Icon } from '@/components/icon'
import { cn } from '@/lib/utils'

/**
 * The circled × at the end of a search field with text in it. It keeps focus in the field, so
 * the user types again straight away.
 */
export function ClearButton({ onClear, className }: { onClear: () => void; className?: string }) {
  return (
    <button
      type="button"
      aria-label="Clear"
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClear}
      className={cn(
        'flex size-5 flex-none items-center justify-center rounded-full text-faint transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:outline-none',
        className,
      )}
    >
      <Icon icon={CancelCircleIcon} size="sm" />
    </button>
  )
}
