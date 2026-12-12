import type { Thread } from '@ferro/protocol'

import { focusedColumn, slotOf } from '@/features/layout/columns'
import { useLayout } from '@/features/layout/store'
import { openThread } from '@/features/threads/store'

import { MENU_PARTS, type MenuKind } from './menu-parts'

/**
 * Open beside: the thread in a column next to the one the user is in. It shows only when there
 * is room for two and the thread isn't on screen already.
 */
export function OpenItems({
  thread,
  onDone,
  menu = 'dropdown',
}: {
  thread: Thread
  onDone: () => void
  menu?: MenuKind
}) {
  const { Item, Separator, Shortcut } = MENU_PARTS[menu]
  const shown = useLayout((layout) => slotOf(layout, thread.id) !== undefined)
  const room = useLayout((layout) => layout.fitsBeside())
  const here = useLayout((layout) => focusedColumn(layout).thread === thread.id)
  if (shown || here || !room) return null

  return (
    <>
      <Item
        onClick={() => {
          openThread(thread.id, 'beside')
          onDone()
        }}
      >
        Open beside
        <Shortcut>⌘Click</Shortcut>
      </Item>
      <Separator />
    </>
  )
}
