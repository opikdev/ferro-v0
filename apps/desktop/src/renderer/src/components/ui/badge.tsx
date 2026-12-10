import { mergeProps } from '@base-ui/react/merge-props'
import { useRender } from '@base-ui/react/use-render'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'

/** The prototype's `.chip`: a short state in the colour of what it means. */
const badgeVariants = cva(
  'inline-flex h-6 w-fit shrink-0 items-center gap-1.5 rounded-full px-2.25 text-[12px] whitespace-nowrap [&>svg]:pointer-events-none [&>svg]:size-3.5',
  {
    variants: {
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
    defaultVariants: { tone: 'neutral' },
  },
)

function Badge({
  className,
  tone = 'neutral',
  render,
  ...props
}: useRender.ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return useRender({
    defaultTagName: 'span',
    props: mergeProps<'span'>({ className: cn(badgeVariants({ tone }), className) }, props),
    render,
    state: { slot: 'badge', tone },
  })
}

export { Badge, badgeVariants }
