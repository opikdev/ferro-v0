import { mergeProps } from '@base-ui/react/merge-props'
import { useRender } from '@base-ui/react/use-render'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'

// Ferro's `.chip`: a short state. The default variant is the neutral raised chip.
const badgeVariants = cva(
  'group/badge inline-flex h-6 w-fit shrink-0 items-center justify-center gap-1.5 overflow-hidden rounded-full px-2.25 text-[12px] whitespace-nowrap transition-colors duration-(--duration-fast) has-data-[icon=inline-end]:pr-1.75 has-data-[icon=inline-start]:pl-1.75 aria-invalid:border-destructive [&>svg]:pointer-events-none [&>svg]:size-3.5!',
  {
    variants: {
      variant: {
        default: 'bg-raised text-subtle-foreground [a]:hover:bg-hover',
        secondary: 'bg-hover text-foreground [a]:hover:bg-selected',
        destructive: 'bg-destructive-tint text-destructive [a]:hover:bg-destructive-tint-strong',
        outline: 'border border-border text-foreground [a]:hover:bg-hover',
        ghost: 'text-subtle-foreground hover:bg-hover hover:text-foreground',
        link: 'text-muted-foreground underline-offset-4 hover:text-foreground hover:underline',
      },
      // Ferro only: a chip in the colour of what it means. Listed after `variant` so it wins.
      tone: {
        neutral: 'bg-raised text-subtle-foreground',
        progress: 'bg-progress-tint text-progress',
        attention: 'bg-attention-tint text-attention',
        destructive: 'bg-destructive-tint text-destructive',
        merged: 'bg-merged-tint text-merged',
        info: 'bg-info-tint text-info',
        review: 'bg-review-tint text-review',
        stopped: 'bg-stopped-tint text-stopped',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
)

function Badge({
  className,
  variant = 'default',
  tone,
  render,
  ...props
}: useRender.ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return useRender({
    defaultTagName: 'span',
    props: mergeProps<'span'>(
      {
        className: cn(badgeVariants({ variant, tone }), className),
      },
      props,
    ),
    render,
    state: {
      slot: 'badge',
      variant,
      tone,
    },
  })
}

export { Badge, badgeVariants }
