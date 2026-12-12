import { Autocomplete } from '@base-ui/react/autocomplete'
import { Dialog } from '@base-ui/react/dialog'
import type { BaseUIEvent } from '@base-ui/react/types'
import { Search01Icon } from '@hugeicons/core-free-icons'
import { type KeyboardEvent, type RefObject, useEffect, useRef, useState } from 'react'

import { ClearButton } from '@/components/clear-button'
import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Skeleton } from '@/components/ui/skeleton'
import { AgentTile } from '@/features/agents/agent-tile'
import { useRoster } from '@/features/agents/store'
import { canRun, registerCommand } from '@/features/commands/registry'
import { useDaemonStatus } from '@/features/daemon/status'
import { useFetched } from '@/features/daemon/use-fetched'
import { FileIcon } from '@/features/files/file-icon'
import { focusedColumn } from '@/features/layout/columns'
import { useLayout } from '@/features/layout/store'
import { ProviderLogo } from '@/features/providers/provider-logo'
import { useProviders } from '@/features/providers/store'
import { groupOf } from '@/features/sidebar/order'
import { NeedBadge } from '@/features/tasks/need-badge'
import { StatusIcon } from '@/features/tasks/status-icon'
import { useTasks } from '@/features/tasks/store'
import { ProjectTile } from '@/features/threads/project-tile'
import { useThread, useThreads } from '@/features/threads/store'
import { useUpdates } from '@/features/updates/store'
import { cn } from '@/lib/utils'

import type { CommandId } from '../../../../shared/commands'
import { CARD_COMMANDS, keysOf } from './actions'
import { type Files, type Item, type Lead, type Notice, search } from './items'
import { completion, isHelp, modeOf, PREFIXES } from './modes'
import { recentPicks, rememberPick } from './recent'
import { setPaletteOpen, usePalette } from './store'

/** Rows a file list shows while it loads. */
const LOADING_ROWS = 3
/** A file search in the mixed list waits for this many characters, as `search` does. */
const FILES_FROM = 2

/** Finds a thread, file, agent, action or setting by name; opened with ⌘K, ⌘⇧P or ⌘P. */
export function PaletteView() {
  const open = usePalette((state) => state.open)
  const input = useRef<HTMLInputElement>(null)
  return (
    <Dialog.Root open={open} onOpenChange={setPaletteOpen}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-dialog bg-black/45 transition-opacity duration-120 ease-out data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none" />
        <Dialog.Popup
          aria-label="Command palette"
          initialFocus={input}
          className="fixed top-[12vh] left-1/2 z-dialog w-[min(600px,92vw)] -translate-x-1/2 overflow-hidden rounded-3xl bg-raised shadow-[0_20px_60px_rgba(0,0,0,0.5),inset_0_0_0_1px_var(--border)] transition-[opacity,scale,translate] duration-120 ease-out outline-none data-ending-style:opacity-0 data-starting-style:-translate-y-1 data-starting-style:scale-98 data-starting-style:opacity-0 motion-reduce:transition-none"
        >
          <Palette input={input} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function run(item: Item, alt = false): void {
  setPaletteOpen(false)
  rememberPick(item.id)
  if (alt && item.alt) item.alt()
  else item.run()
}

/** The open thread's files, listed only when a search asks for them. */
function useFiles(wanted: boolean, thread: string | undefined, worktree: boolean): Files {
  const key = wanted && thread && worktree ? thread : null
  const fetched = useFetched(
    key,
    () => window.ferro.request('files.list', { thread: thread ?? '' }),
    0,
  )
  if (!thread || !worktree) return { state: 'none' }
  if (!wanted) return { state: 'loading' }
  return fetched.state === 'failed' ? { state: 'failed' } : fetched
}

// Mounted only while open, so each opening starts from what it was opened with.
function Palette({ input }: { input: RefObject<HTMLInputElement | null> }) {
  const threads = useThreads((state) => state.threads)
  const projects = useThreads((state) => state.projects)
  const tasks = useTasks((state) => state.tasks)
  const providers = useProviders((state) => state.providers)
  const connected = useDaemonStatus((state) => state.state === 'connected')
  const updatable = useUpdates((state) => state.status.state !== 'off')
  const initial = usePalette((state) => state.initial)
  const [query, setQuery] = useState(initial)
  // ⌘P while the palette is open switches it to files.
  const [opened, setOpened] = useState(initial)
  if (opened !== initial) {
    setOpened(initial)
    setQuery(initial)
  }
  // Read once per opening: the palette covers the cards, so they can't change under it.
  const [cardCommands] = useState(() => CARD_COMMANDS.filter(canRun))
  const [recent] = useState(recentPicks)
  const [now] = useState(Date.now)
  const anchor = useThread(useLayout((layout) => focusedColumn(layout).thread))
  const agents = useRoster(anchor?.project)
  const help = isHelp(query)
  const { mode, prefix, words } = modeOf(help ? '' : query)
  const files = useFiles(
    mode === 'files' || (mode === 'all' && words.trim().length >= FILES_FROM),
    anchor?.id,
    anchor !== undefined && anchor.kind !== 'goal',
  )
  const found = search(help ? '' : query, {
    threads,
    projects,
    updatable,
    cardCommands,
    anchor,
    anchorDone: anchor !== undefined && groupOf(anchor, tasks, threads) === 'done',
    agents,
    providers,
    files,
    connected,
    recent,
    now,
  })
  const highlighted = useRef<Item | undefined>(undefined)
  const shown = found.sections.flatMap((section) => section.items)
  const order = new Map(shown.map((item, index) => [`${item.group}:${item.id}`, index]))
  const picks = useRef(shown)
  useEffect(() => {
    picks.current = shown
  })
  const holdingMod = usePickKeys(picks)

  const onKeyDown = (event: BaseUIEvent<KeyboardEvent<HTMLInputElement>>) => {
    if (event.key === 'Escape') {
      // The list is always open inline, so it would otherwise keep Escape for itself.
      event.preventBaseUIHandler()
      if (query === '') {
        setPaletteOpen(false)
      } else {
        // The dialog would close on it too; a search to clear comes first.
        event.stopPropagation()
        setQuery('')
      }
    } else if (event.key === 'Tab' && completion(query)) {
      event.preventDefault()
      setQuery(completion(query) ?? query)
    } else if (event.key === 'Backspace' && prefix !== '' && words === '') {
      event.preventDefault()
      setQuery('')
    } else if (event.key === 'Enter' && event.metaKey && highlighted.current?.alt) {
      event.preventDefault()
      event.preventBaseUIHandler()
      run(highlighted.current, true)
    }
  }

  return (
    <Autocomplete.Root
      inline
      open
      mode="none"
      autoHighlight="always"
      items={
        help
          ? []
          : found.sections.map((section) => ({ value: section.group, items: section.items }))
      }
      value={query}
      onValueChange={setQuery}
      onItemHighlighted={(item: Item | undefined) => {
        highlighted.current = item
      }}
      itemToStringValue={(item: Item) => item.label}
    >
      <div className="flex h-12.5 items-center gap-2.5 border-b border-border px-3.5 text-muted-foreground">
        <Icon icon={Search01Icon} size="md" />
        <Autocomplete.Input
          ref={input}
          aria-label="Search threads, files, agents and actions"
          placeholder="Search threads, files, actions…"
          onKeyDown={onKeyDown}
          className="min-w-0 flex-1 bg-transparent text-[15px] text-foreground outline-none placeholder:text-faint"
        />
        <Autocomplete.Clear render={<ClearButton />} />
        <Kbd>esc</Kbd>
      </div>
      {!help && (
        <fieldset aria-label="Search in" className="flex gap-1.5 border-b border-border px-3 py-2">
          {PREFIXES.map((each) => (
            <button
              key={each.mode}
              type="button"
              aria-pressed={mode === each.mode}
              // Keeps the caret in the search, so typing carries on after a click.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setQuery(mode === each.mode ? words : each.prefix + words)}
              className="h-6 rounded-full px-2.25 font-mono text-[12px] text-muted-foreground hover:bg-hover hover:text-foreground aria-pressed:bg-selected aria-pressed:text-foreground"
            >
              {each.chip}
            </button>
          ))}
        </fieldset>
      )}
      {help && <Help onPick={setQuery} />}
      {!help && found.notice && <NoticeRow notice={found.notice} />}
      {!help && found.sections.length === 0 && query.trim() !== '' && found.notice === null && (
        <div className="px-2.5 py-6 text-center">
          <p className="text-subtle-foreground">Nothing matches “{words.trim() || query}”.</p>
          <p className="mt-1 text-[12px] text-muted-foreground">
            Try @thread, @file, @agent or &gt; for actions, or ? for help.
          </p>
        </div>
      )}
      <Autocomplete.List className="max-h-[52vh] overflow-auto p-1.5 empty:hidden">
        {(group: { value: string; items: Item[] }) => (
          <Autocomplete.Group key={group.value} items={group.items}>
            <Autocomplete.GroupLabel className="px-2.5 pt-2 pb-1 text-[11.5px] text-muted-foreground">
              {group.value}
            </Autocomplete.GroupLabel>
            <Autocomplete.Collection>
              {(item: Item) => (
                <Autocomplete.Item
                  key={`${item.group}:${item.id}`}
                  value={item}
                  onClick={(event) => run(item, event.metaKey)}
                  className="flex h-9 cursor-default items-center gap-2.5 rounded-lg px-2.5 text-subtle-foreground data-highlighted:bg-hover data-highlighted:text-foreground"
                >
                  <LeadMark lead={item.lead} />
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    <span className="truncate">
                      <Highlighted text={item.label} positions={item.positions} />
                    </span>
                    {item.detail && (
                      <span className="min-w-0 truncate text-[12px] text-faint">{item.detail}</span>
                    )}
                    {item.state === 'working' && <StatusIcon column="working" size="xs" />}
                  </span>
                  {item.need && <NeedBadge need={item.need} />}
                  {item.aside && (
                    <span className="max-w-[40%] flex-none truncate text-[11.5px] text-muted-foreground">
                      {item.aside}
                    </span>
                  )}
                  <ItemKeys
                    keys={item.keys}
                    pick={holdingMod ? order.get(`${item.group}:${item.id}`) : undefined}
                  />
                </Autocomplete.Item>
              )}
            </Autocomplete.Collection>
          </Autocomplete.Group>
        )}
      </Autocomplete.List>
    </Autocomplete.Root>
  )
}

/** ⌘1 to ⌘9 run the first nine results: the keys that pick a tab, taken while the palette is open. */
const PICK_COMMANDS: readonly CommandId[] = [
  'tab1',
  'tab2',
  'tab3',
  'tab4',
  'tab5',
  'tab6',
  'tab7',
  'tab8',
  'lastTab',
]

/** Takes the pick keys while the palette is open; true while ⌘ is held, to show them. */
function usePickKeys(picks: RefObject<readonly Item[]>): boolean {
  const [holding, setHolding] = useState(false)
  useEffect(() => {
    const stops = PICK_COMMANDS.map((id, index) =>
      registerCommand(id, {
        run: () => {
          const item = picks.current[index]
          if (item) run(item)
        },
        enabled: () => picks.current[index] !== undefined,
      }),
    )
    const hold = (event: KeyboardEvent | globalThis.KeyboardEvent) => setHolding(event.metaKey)
    const letGo = () => setHolding(false)
    window.addEventListener('keydown', hold)
    window.addEventListener('keyup', hold)
    window.addEventListener('blur', letGo)
    return () => {
      for (const stop of stops) stop()
      window.removeEventListener('keydown', hold)
      window.removeEventListener('keyup', hold)
      window.removeEventListener('blur', letGo)
    }
  }, [picks])
  return holding
}

/** A result's own keys, or while ⌘ is held, the one that picks it. */
function ItemKeys({ keys, pick }: { keys: string | undefined; pick: number | undefined }) {
  const id = pick === undefined ? undefined : PICK_COMMANDS[pick]
  const shown = id ? keysOf(id) : keys
  return shown ? <Kbd>{shown}</Kbd> : null
}

/** What `?` shows: the prefixes, which pick one when clicked, and the palette's keys. */
function Help({ onPick }: { onPick: (query: string) => void }) {
  const keys: readonly (readonly [string, string])[] = [
    ['↵', 'Open the result'],
    ['⌘↵', 'Open a thread beside this one'],
    [`${keysOf('tab1') ?? '⌘1'}–9`, 'Open one of the first nine results'],
    ['Tab', 'Finish a prefix'],
    ['esc', 'Clear the search, then close'],
  ]
  return (
    <div className="flex flex-col gap-3 p-3 text-[13px]">
      <section aria-label="Search in">
        <h2 className="px-1 pb-1 text-[11.5px] text-muted-foreground">Search in</h2>
        {PREFIXES.map((each) => (
          <button
            key={each.mode}
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onPick(each.prefix)}
            className="flex h-8 w-full items-center gap-3 rounded-lg px-2 text-left hover:bg-hover"
          >
            <span className="w-20 font-mono text-[12px] text-foreground">{each.chip}</span>
            <span className="text-subtle-foreground">{each.about}</span>
          </button>
        ))}
      </section>
      <section aria-label="Keys">
        <h2 className="px-1 pb-1 text-[11.5px] text-muted-foreground">Keys</h2>
        {keys.map(([key, what]) => (
          <p key={key} className="flex h-7 items-center gap-3 px-2">
            <span className="w-20">
              <Kbd>{key}</Kbd>
            </span>
            <span className="text-subtle-foreground">{what}</span>
          </p>
        ))}
      </section>
    </div>
  )
}

function LeadMark({ lead }: { lead: Lead }) {
  switch (lead.type) {
    case 'icon':
      return <Icon icon={lead.icon} size="md" />
    case 'project':
      return lead.project ? (
        <ProjectTile project={lead.project} small />
      ) : (
        <span aria-hidden className="size-4 flex-none" />
      )
    case 'file':
      return <FileIcon name={lead.name} />
    case 'agent':
      return <AgentTile agent={lead.agent} small />
    case 'provider':
      return <ProviderLogo provider={lead.provider} className="size-4" />
  }
}

/** The label with the characters the query matched drawn brighter. */
function Highlighted({
  text,
  positions,
}: {
  text: string
  positions?: readonly number[] | undefined
}) {
  if (!positions || positions.length === 0) return text
  const matched = new Set(positions)
  const runs: { text: string; matched: boolean }[] = []
  // By UTF-16 index, as the matcher counts.
  for (let at = 0; at < text.length; at++) {
    const char = text.charAt(at)
    const last = runs.at(-1)
    if (last && last.matched === matched.has(at)) last.text += char
    else runs.push({ text: char, matched: matched.has(at) })
  }
  return runs.map((each, at) =>
    each.matched ? (
      // oxlint-disable-next-line react/no-array-index-key -- runs have no identity but their place
      <span key={at} className="font-medium text-foreground">
        {each.text}
      </span>
    ) : (
      each.text
    ),
  )
}

function NoticeRow({ notice }: { notice: Notice }) {
  switch (notice) {
    case 'offline':
      return (
        <div className="flex items-center gap-3 border-b border-border px-3.5 py-2 text-[12.5px] text-attention">
          <span className="flex-1">
            The background service isn’t running, so threads and files can’t be searched.
          </span>
          <Button
            variant="ghost"
            onClick={() => {
              window.ferro.daemon.retry().catch((error: unknown) => {
                console.error('could not retry ferrod:', error)
              })
            }}
          >
            Try again
          </Button>
        </div>
      )
    case 'noThread':
      return (
        <p className="px-4 py-5 text-center text-muted-foreground">
          Open a thread to search its files.
        </p>
      )
    case 'filesFailed':
      return (
        <p className="px-4 py-5 text-center text-muted-foreground">
          Couldn’t list this thread’s files.
        </p>
      )
    case 'filesLoading':
      return (
        <div aria-label="Listing files" className="flex flex-col gap-1 p-1.5">
          {Array.from({ length: LOADING_ROWS }, (_, at) => (
            <Skeleton key={at} className={cn('h-9 rounded-lg', at > 0 && 'opacity-60')} />
          ))}
        </div>
      )
  }
}
