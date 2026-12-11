import type { Thread } from '@ferro/protocol'

import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { findThread, stripOf } from '@/features/layout/layout'
import { useLayout } from '@/features/layout/store'
import { openThread } from '@/features/threads/store'

/**
 * Where a thread can open besides the card the user is in: a new tab there, or a new card
 * beside it. Each shows only when it would do something.
 */
export function OpenItems({ thread, onDone }: { thread: Thread; onDone: () => void }) {
  const openIn = useLayout((layout) => findThread(layout, thread.id)?.card)
  const open = openIn !== undefined
  const focused = useLayout((layout) => layout.focused)
  // The focused card's only tab can't move out beside it.
  const stuck = useLayout(
    (layout) => openIn === focused && (stripOf(layout, focused)?.tabs.length ?? 0) < 2,
  )
  const right = useLayout((layout) => !stuck && layout.fits(focused, 'row', 'thread'))
  const below = useLayout((layout) => !stuck && layout.fits(focused, 'column', 'thread'))
  const run = (action: () => void) => () => {
    action()
    onDone()
  }
  if (open && !right && !below) return null

  return (
    <>
      {!open && (
        <DropdownMenuItem onClick={run(() => openThread(thread.id, 'tab'))}>
          Open in new tab
        </DropdownMenuItem>
      )}
      {right && (
        <DropdownMenuItem
          onClick={run(() => openThread(thread.id, { beside: focused, axis: 'row' }))}
        >
          Open to the right
        </DropdownMenuItem>
      )}
      {below && (
        <DropdownMenuItem
          onClick={run(() => openThread(thread.id, { beside: focused, axis: 'column' }))}
        >
          Open below
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
    </>
  )
}
