import type { ComponentProps } from 'react'

import { cn } from '@/lib/utils'

/** A banner that stays until what it reports is fixed; actions sit on its right. */
function Alert({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert"
      role="alert"
      className={cn(
        'grid grid-cols-[auto_1fr_auto] items-start gap-x-2.5 rounded-xl bg-raised py-2.5 pr-2.5 pl-3 text-left shadow-[inset_0_0_0_1px_var(--border)] [&>svg]:mt-0.5 [&>svg]:size-4',
        className,
      )}
      {...props}
    />
  )
}

function AlertContent({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="alert-content" className={cn('min-w-0', className)} {...props} />
}

function AlertTitle({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="alert-title" className={cn('text-foreground', className)} {...props} />
}

function AlertDescription({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-description"
      className={cn('text-[12.5px] break-words text-subtle-foreground select-text', className)}
      {...props}
    />
  )
}

function AlertActions({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-actions"
      className={cn('flex items-center gap-1.5 self-center', className)}
      {...props}
    />
  )
}

export { Alert, AlertActions, AlertContent, AlertDescription, AlertTitle }
