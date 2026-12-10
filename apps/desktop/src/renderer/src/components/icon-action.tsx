import { type IconSvgElement, HugeiconsIcon } from '@hugeicons/react'

import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

interface IconActionProps {
  icon: IconSvgElement
  label: string
  onClick: () => void
  disabled?: boolean
  className?: string
}

/** An icon-only button, named by its tooltip and for screen readers. */
export function IconAction({ icon, label, onClick, disabled = false, className }: IconActionProps) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            disabled={disabled}
            onClick={onClick}
            className={className}
          />
        }
      >
        <HugeiconsIcon icon={icon} size={16} strokeWidth={1.5} />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}
