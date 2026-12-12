import * as ResizablePrimitive from 'react-resizable-panels'

import { cn } from '@/lib/utils'

// Sizes set in code (a fold, a double-click reset) slide; a drag follows the pointer with no lag, and the first layout doesn't grow from nothing.
function ResizablePanelGroup({ className, ...props }: ResizablePrimitive.GroupProps) {
  return (
    <ResizablePrimitive.Group
      data-slot="resizable-panel-group"
      className={cn(
        'flex h-full w-full aria-[orientation=vertical]:flex-col [&:not([data-resizing])>[data-panel]]:[transition:flex-grow_var(--duration-expand)_var(--ease-out-quint)] motion-reduce:[&>[data-panel]]:transition-none',
        className,
      )}
      {...props}
    />
  )
}

function ResizablePanel({ ...props }: ResizablePrimitive.PanelProps) {
  return <ResizablePrimitive.Panel data-slot="resizable-panel" {...props} />
}

// The gap between two panels doubles as their handle: invisible until hovered or dragged, then a short line. Double-click puts the panel back to its default size.
function ResizableHandle({
  withHandle,
  className,
  ...props
}: ResizablePrimitive.SeparatorProps & {
  withHandle?: boolean
}) {
  return (
    <ResizablePrimitive.Separator
      data-slot="resizable-handle"
      className={cn(
        'relative flex shrink-0 items-center justify-center outline-none after:rounded-full after:transition-colors after:duration-(--duration-fast) aria-[orientation=horizontal]:h-1.5 aria-[orientation=horizontal]:w-full aria-[orientation=horizontal]:after:h-0.5 aria-[orientation=horizontal]:after:w-8 aria-[orientation=vertical]:h-full aria-[orientation=vertical]:w-1.5 aria-[orientation=vertical]:after:h-8 aria-[orientation=vertical]:after:w-0.5 data-[separator=active]:after:bg-faint data-[separator=disabled]:pointer-events-none data-[separator=focus]:after:bg-faint data-[separator=hover]:after:bg-border [&[aria-orientation=horizontal]>div]:rotate-90',
        className,
      )}
      {...props}
    >
      {withHandle && <div className="z-10 flex h-6 w-1 shrink-0 rounded-lg bg-border" />}
    </ResizablePrimitive.Separator>
  )
}

export { ResizableHandle, ResizablePanel, ResizablePanelGroup }
