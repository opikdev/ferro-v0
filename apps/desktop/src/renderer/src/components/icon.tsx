import { type IconSvgElement, HugeiconsIcon } from '@hugeicons/react'

import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useKeymap } from '@/features/commands/use-keymap'
import { cn } from '@/lib/utils'

import { type CommandId, formatChord, toAriaKeys } from '../../../shared/commands'

const ICON_PX = { xs: 12, sm: 14, md: 16, lg: 18 } as const
// The kit sizes any svg without a size-* class to 16px, so each size also names its class.
const ICON_CLASS = { xs: 'size-3', sm: 'size-3.5', md: 'size-4', lg: 'size-4.5' } as const
export type IconSize = keyof typeof ICON_PX

interface IconProps {
  icon: IconSvgElement
  size?: IconSize | undefined
  className?: string
}

/** Every icon in the app: one stroke, a few fixed sizes, coloured by its text. */
export function Icon({ icon, size = 'sm', className }: IconProps) {
  return (
    <HugeiconsIcon
      icon={icon}
      size={ICON_PX[size]}
      strokeWidth={1.5}
      // Kit parts that size their icons (menu items, trace steps) still size this one.
      data-icon-auto={className?.includes('size-') ? undefined : ''}
      className={cn('flex-none', ICON_CLASS[size], className)}
    />
  )
}

interface IconActionProps {
  icon: IconSvgElement
  label: string
  onClick: () => void
  /** The command it runs, so its tooltip shows the command's keys. */
  command?: CommandId
  className?: string
}

/** The prototype's `.ib`: an icon-only button, named by its tooltip and for screen readers. */
export function IconAction({ icon, label, onClick, command, className }: IconActionProps) {
  const keysOf = useKeymap()
  const [keys] = command ? keysOf(command) : []
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            aria-label={label}
            aria-keyshortcuts={keys && toAriaKeys(keys)}
            onClick={onClick}
            className={className}
          />
        }
      >
        <Icon icon={icon} />
      </TooltipTrigger>
      <TooltipContent>
        {label}
        {keys && <Kbd>{formatChord(keys)}</Kbd>}
      </TooltipContent>
    </Tooltip>
  )
}
