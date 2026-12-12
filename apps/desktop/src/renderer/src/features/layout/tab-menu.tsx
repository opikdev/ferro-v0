import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from '@/components/ui/context-menu'
import { useKeys } from '@/features/commands/use-keymap'

import { type CommandId, formatChord } from '../../../../shared/commands'
import { cardOfTab, type Slot, toolCards, toolsAt, toolsKey } from './columns'
import { tabInfo } from './kinds'
import { useLayout } from './store'
import { activeTab, type Tab } from './tabs'
import type { CardId } from './tree'

function Keys({ command }: { command: CommandId }) {
  const [keys] = useKeys(command)
  return keys ? <ContextMenuShortcut>{formatChord(keys)}</ContextMenuShortcut> : null
}

interface TabMenuItemsProps {
  slot: Slot
  /** The card the tab is drawn in, which a folded tab isn't its own. */
  card: CardId
  tab: Tab
  onDone: () => void
}

/** What a tool tab offers on right-click; items that can't run here are left out. */
export function TabMenuItems({ slot, tab, onDone }: TabMenuItemsProps) {
  const layout = useLayout()
  const tools = toolsAt(layout, slot)
  const owner = cardOfTab(tools, tab.id)
  const drawn = layout.views[slot]
  const own = owner !== undefined && drawn?.sheet === null && !drawn.folded.has(tab.id)
  const tabs = (owner === undefined ? undefined : tools.strips[owner]?.tabs) ?? []
  const at = tabs.findIndex((each) => each.id === tab.id)
  const several = tabs.length > 1
  const others = own ? toolCards(tools).filter((each) => each !== owner && drawn.strips[each]) : []
  const key = toolsKey(layout.columns[slot]?.thread ?? null)
  const reopens = layout.closed.some((entry) => entry.key === key)
  const run = (action: () => void) => () => {
    action()
    onDone()
  }

  return (
    <>
      <ContextMenuItem onClick={run(() => layout.closeTab(slot, tab.id))}>
        Close
        <Keys command="closeTab" />
      </ContextMenuItem>
      {own && several && (
        <ContextMenuItem onClick={run(() => layout.closeOthers(slot, owner, tab.id))}>
          Close others
        </ContextMenuItem>
      )}
      {own && at >= 0 && at < tabs.length - 1 && (
        <ContextMenuItem onClick={run(() => layout.closeAfter(slot, owner, tab.id))}>
          Close to the right
        </ContextMenuItem>
      )}
      {own && (several || others.length > 0) && <ContextMenuSeparator />}
      {own && several && (
        <ContextMenuItem onClick={run(() => layout.moveTabBeside(slot, tab.id, owner, 'row'))}>
          Split right
        </ContextMenuItem>
      )}
      {own && several && (
        <ContextMenuItem onClick={run(() => layout.moveTabBeside(slot, tab.id, owner, 'column'))}>
          Split down
        </ContextMenuItem>
      )}
      {others.length > 0 && (
        <ContextMenuSub>
          <ContextMenuSubTrigger>Move to card</ContextMenuSubTrigger>
          <ContextMenuSubContent>
            {others.map((other) => {
              const strip = tools.strips[other]
              const shown = strip && activeTab(strip)
              return (
                <ContextMenuItem
                  key={other}
                  onClick={run(() => layout.moveTab(slot, tab.id, other, Number.POSITIVE_INFINITY))}
                >
                  {shown ? tabInfo(shown.kind).label : 'Card'}
                </ContextMenuItem>
              )
            })}
          </ContextMenuSubContent>
        </ContextMenuSub>
      )}
      {reopens && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem onClick={run(layout.reopenClosed)}>
            Reopen closed tab
            <Keys command="reopenTab" />
          </ContextMenuItem>
        </>
      )}
    </>
  )
}
