import { Collapsible as CollapsiblePrimitive } from '@base-ui/react/collapsible'

import { cn } from '@/lib/utils'

function Collapsible({ ...props }: CollapsiblePrimitive.Root.Props) {
  return <CollapsiblePrimitive.Root data-slot="collapsible" {...props} />
}

function CollapsibleTrigger({ ...props }: CollapsiblePrimitive.Trigger.Props) {
  return <CollapsiblePrimitive.Trigger data-slot="collapsible-trigger" {...props} />
}

/** Opens with an ease-out and closes faster with an ease-in, so folding feels quick. */
function CollapsibleContent({ className, ...props }: CollapsiblePrimitive.Panel.Props) {
  return (
    <CollapsiblePrimitive.Panel
      data-slot="collapsible-content"
      className={cn(
        'h-(--collapsible-panel-height) overflow-hidden transition-[height,opacity] duration-(--duration-expand) ease-[cubic-bezier(.22,1,.36,1)] data-ending-style:h-0 data-ending-style:opacity-0 data-ending-style:duration-(--duration-collapse) data-ending-style:ease-[cubic-bezier(.32,0,.67,0)] data-starting-style:h-0 data-starting-style:opacity-0',
        className,
      )}
      {...props}
    />
  )
}

export { Collapsible, CollapsibleContent, CollapsibleTrigger }
