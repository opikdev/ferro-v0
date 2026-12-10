import { Switch as SwitchPrimitive } from '@base-ui/react/switch'

import { cn } from '@/lib/utils'

/** The prototype's `.tog`: 30 by 18, a 14px thumb that turns dark on lime. */
function Switch({ className, ...props }: SwitchPrimitive.Root.Props) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        'relative inline-flex h-4.5 w-7.5 shrink-0 cursor-default items-center rounded-full bg-selected transition-colors duration-(--duration-base) data-checked:bg-primary data-disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block size-3.5 translate-x-0.5 rounded-full bg-subtle-foreground transition-[translate,background-color] duration-(--duration-base) ease-out-quint data-checked:translate-x-3.5 data-checked:bg-primary-foreground"
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
