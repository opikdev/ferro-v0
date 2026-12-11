import { Autocomplete } from '@base-ui/react/autocomplete'
import type { Thread } from '@ferro/protocol'
import { ArrowLeft01Icon, PlusSignIcon, Search01Icon } from '@hugeicons/core-free-icons'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'

import { ClearButton } from '@/components/clear-button'
import { Icon } from '@/components/icon'
import { Kbd } from '@/components/ui/kbd'
import { threadStatus } from '@/features/tasks/progress'
import { StatusIcon } from '@/features/tasks/status-icon'
import { useTasks } from '@/features/tasks/store'
import { ago } from '@/features/threads/ago'
import { setDraft } from '@/features/threads/drafts'
import { useNow } from '@/features/threads/now'
import {
  openThread,
  projectOf,
  useInPlainFolder,
  useThread,
  useThreads,
} from '@/features/threads/store'

import { formatChord } from '../../../../shared/commands'
import { CARD_KINDS, KIND_INFO, WORKTREE_KINDS } from './kinds'
import { findThread } from './layout'
import { useIsHere } from './place'
import { useLayout, useOpenThreads } from './store'
import { type CardKind, DRAFT, type Tab } from './tabs'
import { threadPicks } from './thread-picks'
import type { CardId } from './tree'

/** The new-thread composer's draft, which "New thread with this text" fills. */
const NEW_DRAFT = 'new'
const NEW_THREAD_KEYS = formatChord('mod+n')

interface PickerProps {
  card: CardId
  tab: Tab
}

/** An empty tab: pick a kind, and for a Thread tab, which thread. */
export function Picker({ card, tab }: PickerProps) {
  const [query, setQuery] = useState<string | null>(null)
  if (query !== null)
    return (
      <ThreadStep
        card={card}
        tab={tab}
        query={query}
        onQuery={setQuery}
        onBack={() => setQuery(null)}
      />
    )
  return <KindStep card={card} tab={tab} onThread={setQuery} />
}

interface KindStepProps extends PickerProps {
  /** Goes on to pick a thread, with what the user typed so far. */
  onThread: (query: string) => void
}

function KindStep({ card, tab, onThread }: KindStepProps) {
  const setTab = useLayout((layout) => layout.setTab)
  const anchor = useThread(useLayout((layout) => layout.anchor))
  const hasThreads = useThreads((state) => state.threads.length > 0)
  const plain = useInPlainFolder(anchor)
  const here = useIsHere({ card, tab: tab.id })
  const list = useRef<HTMLDivElement>(null)
  // A companion follows the thread the user is in, so without one there is nothing to show.
  const kinds = CARD_KINDS.filter(
    (kind) =>
      kind === 'thread' ||
      ((kind === 'board' ? hasThreads : anchor !== undefined) &&
        !(anchor?.kind === 'goal' && WORKTREE_KINDS.has(kind)) &&
        !(plain && kind === 'changes')),
  )

  useEffect(() => {
    if (here && !list.current?.contains(document.activeElement))
      list.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [here])

  const choose = (kind: CardKind) =>
    kind === 'thread' ? onThread('') : setTab(card, tab.id, { kind, ref: 'follow' })

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const buttons = [...(list.current?.querySelectorAll('button') ?? [])]
    const at = buttons.findIndex((button) => button === document.activeElement)
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    const digit = Number(event.key)
    if (step !== undefined) {
      buttons[(at + step + buttons.length) % buttons.length]?.focus()
    } else if (Number.isInteger(digit) && digit >= 1 && digit <= kinds.length) {
      const kind = kinds[digit - 1]
      if (kind) choose(kind)
    } else if (/^\p{L}$/u.test(event.key)) {
      // Typing a name goes straight to finding that thread.
      onThread(event.key)
    } else return
    event.preventDefault()
  }

  return (
    <div role="tabpanel" className="grid flex-1 place-items-center overflow-auto p-5">
      <div>
        <h2 id={`picker-${tab.id}`} className="mb-3 text-center text-xs text-muted-foreground">
          Open in this card
        </h2>
        <div
          ref={list}
          role="toolbar"
          tabIndex={-1}
          aria-labelledby={`picker-${tab.id}`}
          onKeyDown={onKeyDown}
          className="flex max-w-[calc(4*96px+3*8px)] flex-wrap justify-center gap-2"
        >
          {kinds.map((kind, index) => {
            const info = KIND_INFO[kind]
            return (
              <button
                key={kind}
                type="button"
                title={`${info.purpose} (${index + 1})`}
                onClick={() => choose(kind)}
                className="flex h-20 w-24 flex-col items-center justify-center gap-2 rounded-[10px] bg-raised text-[12.5px] text-subtle-foreground hover:bg-hover hover:text-foreground focus-visible:bg-hover focus-visible:text-foreground focus-visible:outline-none"
              >
                <Icon icon={info.icon} size="lg" />
                {info.label}
              </button>
            )
          })}
        </div>
        <p className="mt-4 text-center text-xs text-muted-foreground">Or drag a thread here.</p>
      </div>
    </div>
  )
}

type Row = { kind: 'new'; text: string } | { kind: 'thread'; thread: Thread }

interface ThreadStepProps extends PickerProps {
  query: string
  onQuery: (query: string) => void
  onBack: () => void
}

function ThreadStep({ card, tab, query, onQuery, onBack }: ThreadStepProps) {
  const threads = useThreads((state) => state.threads)
  const projects = useThreads((state) => state.projects)
  const seen = useThreads((state) => state.seen)
  const tasks = useTasks((state) => state.tasks)
  const open = useOpenThreads()
  const setTab = useLayout((layout) => layout.setTab)
  const now = useNow()
  const input = useRef<HTMLInputElement>(null)
  const picks = threadPicks(query, { threads, projects, tasks, seen })
  const typed = query.trim()
  const newRow: Row = { kind: 'new', text: picks.groups.length === 0 ? typed : '' }
  const groups = [
    { value: 'new', label: '', items: [newRow] },
    ...picks.groups.map((group) => ({
      value: group.group,
      label: group.label,
      items: group.threads.map((thread): Row => ({ kind: 'thread', thread })),
    })),
  ]

  useEffect(() => input.current?.focus({ preventScroll: true }), [])

  const pick = (row: Row) => {
    if (row.kind === 'new') {
      if (row.text) setDraft(NEW_DRAFT, row.text)
      setTab(card, tab.id, DRAFT)
      return
    }
    // A thread has one Thread tab: one open elsewhere is where the user goes.
    const elsewhere = findThread(useLayout.getState(), row.thread.id)
    openThread(row.thread.id, elsewhere ? 'focused' : { card })
  }

  return (
    <div role="tabpanel" className="flex flex-1 justify-center overflow-hidden px-5 pt-[12%] pb-5">
      <Autocomplete.Root
        inline
        open
        mode="none"
        autoHighlight="always"
        items={groups}
        value={query}
        onValueChange={onQuery}
        itemToStringValue={(row: Row) => (row.kind === 'new' ? 'New thread' : row.thread.title)}
      >
        <div className="flex min-h-0 w-full max-w-105 flex-col">
          <div className="flex h-9 flex-none items-center gap-2 rounded-lg bg-raised pr-2 pl-1 text-muted-foreground">
            <button
              type="button"
              aria-label="Back to kinds"
              onClick={onBack}
              className="grid size-7 place-items-center rounded-md hover:bg-hover hover:text-foreground"
            >
              <Icon icon={ArrowLeft01Icon} />
            </button>
            <Icon icon={Search01Icon} />
            <Autocomplete.Input
              ref={input}
              aria-label="Find a thread"
              placeholder="Find a thread or start a new one"
              // The list is always open inline, so it would otherwise keep Escape for itself.
              onKeyDown={(event) => {
                if (event.key !== 'Escape') return
                event.preventDefault()
                event.stopPropagation()
                onBack()
              }}
              className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-faint"
            />
            <Autocomplete.Clear render={<ClearButton />} />
          </div>
          <Autocomplete.List className="min-h-0 overflow-auto pt-1.5">
            {(group: (typeof groups)[number]) => (
              <Autocomplete.Group key={group.value} items={group.items}>
                {group.label && (
                  <Autocomplete.GroupLabel className="px-2.5 pt-2.5 pb-1 text-[11.5px] text-muted-foreground">
                    {group.label}
                  </Autocomplete.GroupLabel>
                )}
                <Autocomplete.Collection>
                  {(row: Row) => (
                    <Autocomplete.Item
                      key={row.kind === 'new' ? 'new' : row.thread.id}
                      value={row}
                      onClick={() => pick(row)}
                      className="flex h-8 cursor-default items-center gap-2.5 rounded-lg px-2.5 text-subtle-foreground data-highlighted:bg-hover data-highlighted:text-foreground"
                    >
                      {row.kind === 'new' ? (
                        <>
                          <Icon icon={PlusSignIcon} />
                          <span className="min-w-0 flex-1 truncate">
                            {row.text ? `New thread with “${row.text}”` : 'New thread'}
                          </span>
                          <Kbd>{NEW_THREAD_KEYS}</Kbd>
                        </>
                      ) : (
                        <ThreadPick
                          thread={row.thread}
                          project={projectOf(projects, row.thread.project)?.name}
                          openElsewhere={open.includes(row.thread.id)}
                          age={ago(row.thread.updatedAt, now)}
                        />
                      )}
                    </Autocomplete.Item>
                  )}
                </Autocomplete.Collection>
              </Autocomplete.Group>
            )}
          </Autocomplete.List>
          {picks.groups.length === 0 && typed !== '' && (
            <p className="px-2.5 pt-2 text-[12.5px] text-muted-foreground">
              No threads match “{typed}”.
            </p>
          )}
          {threads.length === 0 && (
            <p className="px-2.5 pt-2 text-[12.5px] text-muted-foreground">No threads yet.</p>
          )}
          {picks.more && (
            <p className="px-2.5 pt-2 text-[12.5px] text-muted-foreground">
              Keep typing to narrow it down.
            </p>
          )}
        </div>
      </Autocomplete.Root>
    </div>
  )
}

interface ThreadPickProps {
  thread: Thread
  project: string | undefined
  openElsewhere: boolean
  age: string
}

function ThreadPick({ thread, project, openElsewhere, age }: ThreadPickProps) {
  const status = threadStatus(thread)
  return (
    <>
      <span className="grid w-3 flex-none place-items-center">
        <StatusIcon column={status.column} size="xs" />
        <span className="sr-only">{status.text}</span>
      </span>
      <span className="min-w-0 flex-1 truncate">{thread.title}</span>
      {project && (
        <span className="max-w-32 flex-none truncate text-muted-foreground">{project}</span>
      )}
      {openElsewhere && <span className="flex-none text-[11.5px] text-muted-foreground">open</span>}
      <span className="flex-none text-right font-mono text-[11.5px] text-muted-foreground tabular-nums">
        {age}
      </span>
    </>
  )
}
