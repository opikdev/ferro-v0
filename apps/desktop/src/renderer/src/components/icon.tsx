import { type IconSvgElement, HugeiconsIcon } from '@hugeicons/react'

import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

interface IconActionProps {
  icon: IconSvgElement
  label: string
  onClick: () => void
  disabled?: boolean
  className?: string
}

/** An icon-only button, named by its tooltip and for screen readers; muted until hovered. */
export function IconAction({ icon, label, onClick, disabled = false, className }: IconActionProps) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={label}
            disabled={disabled}
            onClick={onClick}
            className={cn(
              'grid size-7 flex-none place-items-center rounded-md text-subtle-foreground outline-none hover:bg-hover hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35',
              className,
            )}
          />
        }
      >
        <Icon icon={icon} />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

/** Every icon in the app: one size and stroke, coloured by its text. */
export function Icon({ icon, className }: { icon: IconSvgElement; className?: string }) {
  return (
    <HugeiconsIcon icon={icon} size={16} strokeWidth={1.5} className={cn('flex-none', className)} />
  )
}
