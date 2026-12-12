import { Button as ButtonPrimitive } from '@base-ui/react/button'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'

// Ferro's button: 30 high, radius 6, 12.5/500; icon buttons 28 square. Focus uses the global mark in index.css.
const buttonVariants = cva(
  "group/button inline-flex shrink-0 cursor-default items-center justify-center rounded-md whitespace-nowrap transition-colors duration-(--duration-fast) select-none disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground hover:bg-primary-hover active:brightness-95 aria-expanded:bg-primary-hover',
        outline:
          'border border-border bg-transparent text-foreground hover:bg-hover active:bg-selected aria-expanded:bg-hover',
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
        default:
          'h-7.5 gap-1.5 px-3 text-[12.5px] font-medium has-data-[icon=inline-end]:pr-2.5 has-data-[icon=inline-start]:pl-2.5',
        xs: "h-6 gap-1 px-2 text-[12px] font-medium has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: 'h-7 gap-1 px-2.5 text-[12.5px] font-medium has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2',
        lg: 'h-9 gap-1.5 px-3.5 text-[13px] font-medium has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3',
        icon: 'size-7',
        'icon-xs': "size-5.5 [&_svg:not([class*='size-'])]:size-3",
        'icon-sm': 'size-6',
        'icon-lg': 'size-8',
        /** Ferro only: the prototype's `.pick`, a chip in the composer that opens a choice. */
        pick: 'h-7 gap-1.5 px-2 text-[12.5px]',
        /** Ferro only: a bare button that sits in a line of text. */
        inline: 'h-auto p-0',
      },
    },
    compoundVariants: [
      {
        size: ['icon', 'icon-xs', 'icon-sm', 'icon-lg'],
        variant: 'secondary',
        className: 'text-subtle-foreground',
      },
      // Icon-only actions sit quiet until hovered, so the content around them leads.
      {
        size: ['icon', 'icon-xs', 'icon-sm', 'icon-lg'],
        variant: 'ghost',
        className: 'text-faint',
      },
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
