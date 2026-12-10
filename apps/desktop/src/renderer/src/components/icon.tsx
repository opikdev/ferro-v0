import { type IconSvgElement, HugeiconsIcon } from '@hugeicons/react'

import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

const ICON_PX = { sm: 14, md: 16, lg: 18 } as const
type IconSize = keyof typeof ICON_PX

interface IconProps {
  icon: IconSvgElement
  size?: IconSize
  className?: string
}

/** Every icon in the app: one stroke, a few fixed sizes, coloured by its text. */
export function Icon({ icon, size = 'sm', className }: IconProps) {
  return (
    <HugeiconsIcon
      icon={icon}
      size={ICON_PX[size]}
      strokeWidth={1.5}
      className={cn('flex-none', className)}
    />
  )
}

interface IconActionProps {
  icon: IconSvgElement
  label: string
  onClick: () => void
  className?: string
}

/** An icon-only button, named by its tooltip and for screen readers; dim until hovered. */
export function IconAction({ icon, label, onClick, className }: IconActionProps) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={label}
            onClick={onClick}
            className={cn(
              'grid size-7 flex-none place-items-center rounded-md text-muted-foreground outline-none hover:bg-hover hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring',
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
