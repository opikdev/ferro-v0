import type { Thread } from '@ferro/protocol'
import { Cancel01Icon, DashboardSquare01Icon } from '@hugeicons/core-free-icons'
import { useShallow } from 'zustand/react/shallow'

import { Icon, IconAction } from '@/components/icon'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Kbd } from '@/components/ui/kbd'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useKeymap } from '@/features/commands/use-keymap'
import { useSidebarShown } from '@/features/sidebar/store'
import { oneLine } from '@/features/sidebar/truncated-title'
import { useThread, useThreads } from '@/features/threads/store'
import { ThreadHeader } from '@/features/threads/thread-header'
import { needsAction, useUpdates } from '@/features/updates/store'
import { cn } from '@/lib/utils'

import { type CommandId, formatChord, toAriaKeys } from '../../../../shared/commands'
import { type Slot, toolCards, toolsAt, toolTabs } from './columns'
import { KIND_INFO, kindApplies, TOOL_KINDS } from './kinds'
import { PRESET_IDS, PRESETS } from './presets'
import { useLayout } from './store'
import type { ToolKind } from './tabs'

/** The command that shows each tool, so its tooltip gives the keys. */
export const SHOW_COMMAND: Readonly<Record<ToolKind, CommandId>> = {
  changes: 'showChanges',
  files: 'showFiles',
  shell: 'showShell',
  devServer: 'showDevServer',
  preview: 'showPreview',
  board: 'showBoard',
}

/**
 * One row over the whole column, saying whose cards these are: the thread, its state and branch,
 * a button per tool it can open, its menu, and × when there are two columns.
 */
export function ColumnHeader({ slot }: { slot: Slot }) {
  const id = useLayout((layout) => layout.columns[slot]?.thread ?? null)
  const thread = useThread(id)
  const focused = useLayout((layout) => layout.focused === slot)
  const two = useLayout((layout) => layout.columns.length > 1)
  // With no room for two, one column shows and the other is a switch away.
  const stacked = useLayout(
    (layout) => layout.columns.length > 1 && layout.shown.includes(false) && !layout.maximized,
  )
  const leftmost = useLayout((layout) => layout.shown.indexOf(true) === slot)
  const sidebarShown = useSidebarShown()
  const update = useUpdates((state) => needsAction(state.status))
  const focusSlot = useLayout((layout) => layout.focusSlot)
  const closeColumn = useLayout((layout) => layout.closeColumn)
  // With the sidebar hidden, the left column's header makes room for the lights and the
  // toggle, Search and New thread beside them.
  const lights = !sidebarShown && leftmost

  const close = two && (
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
      className={cn(
        '@container flex h-10 flex-none items-center gap-2 px-2 drag-region',
        focused ? 'text-foreground' : 'text-muted-foreground',
        lights && 'pl-[calc(var(--lights-width)+104px)]',
        // The update's button joins the toggle, Search and New thread there.
        lights && update && 'pl-[calc(var(--lights-width)+134px)]',
      )}
    >
      {stacked && <ColumnSwitcher />}
      {!stacked && thread && (
        <ThreadHeader
          thread={thread}
          tools={<ToolButtons slot={slot} thread={thread} />}
          menu={<LayoutItems slot={slot} />}
          after={close}
        />
      )}
      {(stacked || !thread) && (
        <>
          {!stacked && (
            <h1 className="min-w-0 truncate text-[13.5px] leading-5.5 font-medium tracking-[-0.01em]">
              {id === null ? 'New thread' : ''}
            </h1>
          )}
          <span className="min-w-3 flex-1 self-stretch" />
          <div className="flex flex-none items-center gap-0.5 no-drag-region">
            <ToolButtons slot={slot} thread={thread ?? null} />
            {close}
          </div>
        </>
      )}
    </header>
  )
}

/** A button per tool this column's thread can open, with a dot under those open now. */
function ToolButtons({ slot, thread }: { slot: Slot; thread: Thread | null }) {
  const projects = useThreads((state) => state.projects)
  const open = useLayout(
    useShallow((layout) => toolTabs(toolsAt(layout, slot)).map(({ tab }) => tab.kind)),
  )
  const show = useLayout((layout) => layout.show)
  const keysOf = useKeymap()
  const kinds = TOOL_KINDS.filter((kind) => kindApplies(kind, thread, projects))

  return (
    <>
      <OpenToolMenu slot={slot} kinds={kinds} open={open} />
      {kinds.map((kind) => {
        const { label, icon } = KIND_INFO[kind]
        const [keys] = keysOf(SHOW_COMMAND[kind])
        const shown = open.includes(kind)
        return (
          <Tooltip key={kind}>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={shown ? `${label}, open` : label}
                  aria-keyshortcuts={keys && toAriaKeys(keys)}
                  onClick={() => show(kind, { slot })}
                  className={cn(
                    'relative size-7 place-items-center rounded-md outline-none hover:bg-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50',
                    // A narrow column keeps its room for the title: closed tools wait in the menu.
                    shown ? 'grid text-subtle-foreground' : 'hidden text-faint @2xl:grid',
                  )}
                />
              }
            >
              <Icon icon={icon} />
              {shown && (
                <span aria-hidden className="absolute bottom-0.5 size-1 rounded-full bg-current" />
              )}
            </TooltipTrigger>
            <TooltipContent>
              {label}
              {keys && <Kbd>{formatChord(keys)}</Kbd>}
            </TooltipContent>
          </Tooltip>
        )
      })}
    </>
  )
}

/** ⌘T: the tools this column can open, those not open yet first. */
function OpenToolMenu({
  slot,
  kinds,
  open,
}: {
  slot: Slot
  kinds: readonly ToolKind[]
  open: readonly ToolKind[]
}) {
  const shown = useLayout((layout) => layout.toolMenu === slot)
  const setToolMenu = useLayout((layout) => layout.setToolMenu)
  const show = useLayout((layout) => layout.show)
  const ordered = [
    ...kinds.filter((kind) => !open.includes(kind)),
    ...kinds.filter((kind) => open.includes(kind)),
  ]

  return (
    <DropdownMenu open={shown} onOpenChange={(next) => setToolMenu(next ? slot : null)}>
      <DropdownMenuTrigger
        aria-label="Open tool"
        className={cn(
          'grid size-7 place-items-center rounded-md text-faint outline-none hover:bg-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 aria-expanded:text-foreground @2xl:pointer-events-none @2xl:size-0 @2xl:opacity-0',
          open.length === kinds.length && 'size-0 opacity-0',
        )}
      >
        <Icon icon={DashboardSquare01Icon} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Open tool</DropdownMenuLabel>
        {ordered.map((kind) => (
          <DropdownMenuItem key={kind} onClick={() => show(kind, { slot })}>
            <Icon icon={KIND_INFO[kind].icon} />
            {KIND_INFO[kind].label}
            {open.includes(kind) && (
              <span className="ml-auto size-1 rounded-full bg-current">
                <span className="sr-only">Open</span>
              </span>
            )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The ⋯ menu's layout items: presets for the column's tools, and closing them all. */
function LayoutItems({ slot }: { slot: Slot }) {
  const any = useLayout((layout) => toolCards(toolsAt(layout, slot)).length > 0)
  const applyPreset = useLayout((layout) => layout.applyPreset)
  const closeAllTools = useLayout((layout) => layout.closeAllTools)
  const focusSlot = useLayout((layout) => layout.focusSlot)
  const keysOf = useKeymap()
  const [keys] = keysOf('closeAllTools')

  return (
    <>
      <DropdownMenuSeparator />
      {PRESET_IDS.map((preset) => (
        <DropdownMenuItem
          key={preset}
          onClick={() => {
            focusSlot(slot)
            applyPreset(preset)
          }}
        >
          {PRESETS[preset].label}
        </DropdownMenuItem>
      ))}
      {any && (
        <DropdownMenuItem onClick={() => closeAllTools(slot)}>
          Close all tools
          {keys && <DropdownMenuShortcut>{formatChord(keys)}</DropdownMenuShortcut>}
        </DropdownMenuItem>
      )}
    </>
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
