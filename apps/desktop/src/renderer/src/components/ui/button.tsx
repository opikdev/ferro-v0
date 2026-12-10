import { Button as ButtonPrimitive } from '@base-ui/react/button'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'

/** The prototype's `.btn` (30 high, radius 6, 12.5/500) and `.ib` icon button (28 square). */
const buttonVariants = cva(
  'group/button inline-flex shrink-0 cursor-default items-center justify-center gap-1.5 rounded-md whitespace-nowrap transition-colors duration-(--duration-fast) select-none disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground hover:bg-primary-hover active:brightness-95 aria-expanded:bg-primary-hover',
        secondary:
          'bg-hover text-foreground hover:bg-selected active:brightness-95 aria-expanded:bg-selected',
        ghost:
          'text-subtle-foreground hover:bg-hover hover:text-foreground active:bg-selected aria-expanded:bg-hover aria-expanded:text-foreground',
        destructive:
          'bg-destructive-tint text-destructive hover:bg-destructive-tint-strong active:brightness-95',
        /** Words that act, inside a line of text. */
        link: 'text-muted-foreground hover:text-foreground',
      },
      size: {
        default: "h-7.5 px-3 text-[12.5px] font-medium [&_svg:not([class*='size-'])]:size-3.5",
        icon: "size-7 [&_svg:not([class*='size-'])]:size-3.5",
        /** The prototype's `.pick`: a chip in the composer that opens a choice. */
        pick: "h-7 gap-1.5 px-2 text-[12.5px] [&_svg:not([class*='size-'])]:size-3.5",
        inline: 'h-auto p-0',
      },
    },
    compoundVariants: [
      { size: 'icon', variant: 'secondary', className: 'text-subtle-foreground' },
      // Icon-only actions sit quiet until hovered, so the content around them leads.
      { size: 'icon', variant: 'ghost', className: 'text-faint' },
    ],
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

function Button({
  className,
  variant = 'default',
  size = 'default',
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
