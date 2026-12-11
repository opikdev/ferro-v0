import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu'
import { useKeys } from '@/features/commands/use-keymap'
import { useThread, useThreads } from '@/features/threads/store'

import { type CommandId, formatChord } from '../../../../shared/commands'
import { canCloseTab, openThreads, stripOf } from './layout'
import { canSplitCard } from './room'
import { useLayout } from './store'
import { shorten, tabTitle } from './tab-title'
import { activeTab, type Tab } from './tabs'
import { type CardId, cardIds } from './tree'

function Keys({ command }: { command: CommandId }) {
  const [keys] = useKeys(command)
  return keys ? <DropdownMenuShortcut>{formatChord(keys)}</DropdownMenuShortcut> : null
}

interface TabMenuItemsProps {
  card: CardId
  tab: Tab
  onDone: () => void
}

/** What a tab offers on right-click; items that can't run here are left out. */
export function TabMenuItems({ card, tab, onDone }: TabMenuItemsProps) {
  const layout = useLayout()
  const threads = useThreads((state) => state.threads)
  const loaded = useThreads((state) => state.loaded)
  const anchor = useThread(layout.anchor)
  const tabs = stripOf(layout, card)?.tabs ?? []
  const at = tabs.findIndex((each) => each.id === tab.id)
  const several = tabs.length > 1
  const others = cardIds(layout.tree.root).filter((each) => each !== card)
  const splits = (axis: 'row' | 'column') =>
    several && canSplitCard(layout, card, axis, layout.area, tab.kind)
  const companion = tab.kind !== null && tab.kind !== 'thread'
  const pinned = tab.ref !== null && tab.ref !== 'follow'
  const run = (action: () => void) => () => {
    action()
    onDone()
  }

  return (
    <>
      {canCloseTab(layout, card, tab.id) && (
        <DropdownMenuItem onClick={run(() => layout.closeTab(card, tab.id))}>
          Close
          <Keys command="closeTab" />
        </DropdownMenuItem>
      )}
      {several && (
        <DropdownMenuItem onClick={run(() => layout.closeOthers(card, tab.id))}>
          Close others
        </DropdownMenuItem>
      )}
      {at >= 0 && at < tabs.length - 1 && (
        <DropdownMenuItem onClick={run(() => layout.closeAfter(card, tab.id))}>
          Close to the right
        </DropdownMenuItem>
      )}
      {(splits('row') || splits('column') || others.length > 0) && <DropdownMenuSeparator />}
      {splits('row') && (
        <DropdownMenuItem onClick={run(() => layout.moveTabBeside(tab.id, card, 'row'))}>
          Split right
        </DropdownMenuItem>
      )}
      {splits('column') && (
        <DropdownMenuItem onClick={run(() => layout.moveTabBeside(tab.id, card, 'column'))}>
          Split down
        </DropdownMenuItem>
      )}
      {others.length > 0 && (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Move to card</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {others.map((other) => {
              const strip = stripOf(layout, other)
              const shown = strip && activeTab(strip)
              const label = shown
                ? tabTitle(shown, {
                    threads,
                    anchor: layout.anchor,
                    loaded,
                    several: openThreads(layout).length > 1,
                  }).label
                : 'Card'
              return (
                <DropdownMenuItem
                  key={other}
                  onClick={run(() => layout.moveTab(tab.id, other, Number.POSITIVE_INFINITY))}
                >
                  {label}
                </DropdownMenuItem>
              )
            })}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      )}
      {companion && (pinned || anchor) && <DropdownMenuSeparator />}
      {companion && !pinned && anchor && (
        <DropdownMenuItem
          onClick={run(() =>
            layout.setTab(card, tab.id, { kind: tab.kind, ref: { thread: anchor.id } }),
          )}
        >
          Pin to {shorten(anchor.title)}
        </DropdownMenuItem>
      )}
      {companion && pinned && (
        <DropdownMenuItem
          onClick={run(() => layout.setTab(card, tab.id, { kind: tab.kind, ref: 'follow' }))}
        >
          Follow the thread you’re in
        </DropdownMenuItem>
      )}
      {layout.closed.length > 0 && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={run(layout.reopenClosed)}>
            Reopen closed tab
            <Keys command="reopenTab" />
          </DropdownMenuItem>
        </>
      )}
    </>
  )
}
