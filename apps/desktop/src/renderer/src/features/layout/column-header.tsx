import { Cancel01Icon } from '@hugeicons/core-free-icons'
import { useShallow } from 'zustand/react/shallow'

import { IconAction } from '@/components/icon'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useSidebarShown } from '@/features/sidebar/store'
import { oneLine } from '@/features/sidebar/truncated-title'
import { useThread, useThreads } from '@/features/threads/store'
import { ThreadHeader } from '@/features/threads/thread-header'
import { needsAction, useUpdates } from '@/features/updates/store'
import { cn } from '@/lib/utils'

import type { Slot } from './columns'
import { useThreadCardDrag } from './drop-target'
import { useLayout } from './store'

/**
 * With two thread columns, one row over each saying whose it is: the thread, its state, branch
 * and menu, and × to close the column. With one column the thread card carries all this itself.
 */
export function ColumnHeader({ slot }: { slot: Slot }) {
  const id = useLayout((layout) => layout.columns[slot]?.thread ?? null)
  const thread = useThread(id)
  const focused = useLayout((layout) => layout.focused === slot)
  // With no room for two, one column shows and the other is a switch away.
  const stacked = useLayout((layout) => layout.shown.includes(false) && !layout.maximized)
  const lights = useLights(slot)
  const focusSlot = useLayout((layout) => layout.focusSlot)
  const closeColumn = useLayout((layout) => layout.closeColumn)
  const drag = useThreadCardDrag(slot)

  const close = (
    <IconAction
      icon={Cancel01Icon}
      label="Close column"
      onClick={() => closeColumn(slot)}
      className="size-7 text-faint hover:text-foreground"
    />
  )

  return (
    <header
      onPointerDownCapture={() => focusSlot(slot)}
      // Same height and gap below as the sidebar's header, so the cards line up with its sections.
      className={cn(
        'mb-1.5 flex h-10 flex-none items-center gap-2 px-2 drag-region',
        focused ? 'text-foreground' : 'text-muted-foreground',
        lights,
      )}
    >
      {stacked && <ColumnSwitcher />}
      {!stacked && thread && <ThreadHeader thread={thread} after={close} onTitleDrag={drag} />}
      {!stacked && id === null && (
        <>
          <span className="flex-1 self-stretch" />
          <NewViewSwitch />
          <span className="flex flex-1 items-center justify-end self-stretch">
            <span className="no-drag-region">{close}</span>
          </span>
        </>
      )}
      {(stacked || (id !== null && !thread)) && (
        <>
          <span className="min-w-3 flex-1 self-stretch" />
          <div className="flex flex-none items-center no-drag-region">{close}</div>
        </>
      )}
    </header>
  )
}

/**
 * With the sidebar hidden, the top-left header makes room for the window's lights and the
 * toggle, Search and New thread beside them; the update's button joins them when there is one.
 */
export function useLights(slot: Slot): string | false {
  const leftmost = useLayout((layout) => layout.shown.indexOf(true) === slot)
  const sidebarShown = useSidebarShown()
  const update = useUpdates((state) => needsAction(state.status))
  if (sidebarShown || !leftmost) return false
  return update ? 'pl-[calc(var(--lights-width)+134px)]' : 'pl-[calc(var(--lights-width)+104px)]'
}

/** The new-thread screen's two views, as a pill in the middle of its header. */
export function NewViewSwitch() {
  const view = useLayout((layout) => layout.newView)
  const setNewView = useLayout((layout) => layout.setNewView)

  return (
    <ToggleGroup
      aria-label="New thread or Board"
      value={[view]}
      onValueChange={(pressed) => {
        const next = pressed.at(-1)
        if (next === 'compose' || next === 'board') setNewView(next)
      }}
      className="flex-none no-drag-region"
    >
      <ToggleGroupItem value="compose">New thread</ToggleGroupItem>
      <ToggleGroupItem value="board">Board</ToggleGroupItem>
    </ToggleGroup>
  )
}

/** With room for one column, the two threads as a switch: the one shown and the other. */
function ColumnSwitcher() {
  const threads = useLayout(useShallow((layout) => layout.columns.map((column) => column.thread)))
  const focused = useLayout((layout) => layout.focused)
  const focusSlot = useLayout((layout) => layout.focusSlot)
  const all = useThreads((state) => state.threads)

  return (
    <ToggleGroup
      aria-label="Columns"
      value={[String(focused)]}
      onValueChange={(pressed) => {
        const next = pressed.at(-1)
        if (next === '0' || next === '1') focusSlot(next === '1' ? 1 : 0)
      }}
      className="min-w-0 no-drag-region"
    >
      {threads.map((id, index) => {
        const thread = all.find((each) => each.id === id)
        const title = id === null ? 'New thread' : thread ? oneLine(thread.title) : 'Thread'
        return (
          <ToggleGroupItem
            key={id ?? 'new'}
            value={String(index)}
            className="max-w-48 min-w-0 truncate"
          >
            {thread?.state === 'needsYou' && (
              <span
                aria-hidden
                className="mr-1.5 inline-block size-1.5 rounded-full bg-attention"
              />
            )}
            {title}
          </ToggleGroupItem>
        )
      })}
    </ToggleGroup>
  )
}
