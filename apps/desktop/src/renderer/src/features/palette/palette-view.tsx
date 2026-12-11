import { Autocomplete } from '@base-ui/react/autocomplete'
import { Dialog } from '@base-ui/react/dialog'
import { Search01Icon } from '@hugeicons/core-free-icons'
import { type RefObject, useRef, useState } from 'react'

import { ClearButton } from '@/components/clear-button'
import { Icon } from '@/components/icon'
import { Kbd } from '@/components/ui/kbd'
import { canRun } from '@/features/commands/registry'
import { useLayout } from '@/features/layout/store'
import { useThread, useThreads } from '@/features/threads/store'
import { useUpdates } from '@/features/updates/store'

import { CARD_COMMANDS, type Group, type Item, search } from './items'
import { setPaletteOpen, usePalette } from './store'

const GROUPS: readonly Group[] = ['Threads', 'Actions', 'Settings']

/** Finds a thread or an action by name; opened with ⌘K. */
export function PaletteView() {
  const open = usePalette((state) => state.open)
  const input = useRef<HTMLInputElement>(null)
  return (
    <Dialog.Root open={open} onOpenChange={setPaletteOpen}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-black/45" />
        <Dialog.Popup
          aria-label="Command palette"
          initialFocus={input}
          className="fixed top-[12vh] left-1/2 z-40 w-[min(600px,92vw)] -translate-x-1/2 overflow-hidden rounded-3xl bg-raised shadow-[0_20px_60px_rgba(0,0,0,0.5),inset_0_0_0_1px_var(--border)]"
        >
          <Palette input={input} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function run(item: Item): void {
  setPaletteOpen(false)
  item.run()
}

// Mounted only while open, so each opening starts with an empty search.
function Palette({ input }: { input: RefObject<HTMLInputElement | null> }) {
  const threads = useThreads((state) => state.threads)
  const projects = useThreads((state) => state.projects)
  const updatable = useUpdates((state) => state.status.state !== 'off')
  const [query, setQuery] = useState('')
  // Read once per opening: the palette covers the cards, so they can't change under it.
  const [cardCommands] = useState(() => CARD_COMMANDS.filter(canRun))
  const anchor = useThread(useLayout((layout) => layout.anchor))
  const found = search(query, { threads, projects, updatable, cardCommands, anchor })
  const groups = GROUPS.map((group) => ({
    value: group,
    items: found.filter((item) => item.group === group),
  })).filter((group) => group.items.length > 0)

  return (
    <Autocomplete.Root
      inline
      open
      mode="none"
      autoHighlight="always"
      items={groups}
      value={query}
      onValueChange={setQuery}
      itemToStringValue={(item: Item) => item.label}
    >
      <div className="flex h-12.5 items-center gap-2.5 border-b border-border px-3.5 text-muted-foreground">
        <Icon icon={Search01Icon} size="md" />
        <Autocomplete.Input
          ref={input}
          aria-label="Search threads and actions"
          placeholder="Search threads, or type > for actions"
          // The list is always open inline, so it would otherwise keep Escape for itself.
          onKeyDown={(event) => {
            if (event.key === 'Escape') setPaletteOpen(false)
          }}
          className="min-w-0 flex-1 bg-transparent text-[15px] text-foreground outline-none placeholder:text-faint"
        />
        <Autocomplete.Clear render={<ClearButton />} />
        <Kbd>esc</Kbd>
      </div>
      <Autocomplete.Empty className="px-2.5 py-6 text-center text-subtle-foreground empty:hidden">
        Nothing matches.
      </Autocomplete.Empty>
      <Autocomplete.List className="max-h-[52vh] overflow-auto p-1.5 empty:hidden">
        {(group: (typeof groups)[number]) => (
          <Autocomplete.Group key={group.value} items={group.items}>
            <Autocomplete.GroupLabel className="px-2.5 pt-2 pb-1 text-[11.5px] text-muted-foreground">
              {group.value}
            </Autocomplete.GroupLabel>
            <Autocomplete.Collection>
              {(item: Item) => (
                <Autocomplete.Item
                  key={item.id}
                  value={item}
                  onClick={() => run(item)}
                  className="flex h-9 cursor-default items-center gap-2.5 rounded-lg px-2.5 text-subtle-foreground data-highlighted:bg-hover data-highlighted:text-foreground"
                >
                  <Icon icon={item.icon} size="md" />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.aside && (
                    <span className="flex-none text-[11.5px] text-muted-foreground">
                      {item.aside}
                    </span>
                  )}
                </Autocomplete.Item>
              )}
            </Autocomplete.Collection>
          </Autocomplete.Group>
        )}
      </Autocomplete.List>
    </Autocomplete.Root>
  )
}
