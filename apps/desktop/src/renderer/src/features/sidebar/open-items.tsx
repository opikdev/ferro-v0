import type { Thread } from '@ferro/protocol'

import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
} from '@/components/ui/dropdown-menu'
import { focusedColumn, slotOf } from '@/features/layout/columns'
import { useLayout } from '@/features/layout/store'
import { openThread } from '@/features/threads/store'

/**
 * Open beside: the thread in a column next to the one the user is in. It shows only when there
 * is room for two and the thread isn't on screen already.
 */
export function OpenItems({ thread, onDone }: { thread: Thread; onDone: () => void }) {
  const shown = useLayout((layout) => slotOf(layout, thread.id) !== undefined)
  const room = useLayout((layout) => layout.fitsBeside())
  const here = useLayout((layout) => focusedColumn(layout).thread === thread.id)
  if (shown || here || !room) return null

  return (
    <>
      <DropdownMenuItem
        onClick={() => {
          openThread(thread.id, 'beside')
          onDone()
        }}
      >
        Open beside
        <DropdownMenuShortcut>⌘Click</DropdownMenuShortcut>
      </DropdownMenuItem>
      <DropdownMenuSeparator />
    </>
  )
}
