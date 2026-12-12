import { Autocomplete } from '@base-ui/react/autocomplete'
import type { Branch, WorkIn } from '@ferro/protocol'
import {
  Add01Icon,
  Alert02Icon,
  CloudIcon,
  GitBranchIcon,
  Search01Icon,
  Tick02Icon,
} from '@hugeicons/core-free-icons'
import { type KeyboardEvent, type RefObject, useState } from 'react'

import { Icon } from '@/components/icon'
import { threadStatus } from '@/features/tasks/progress'
import { StatusIcon } from '@/features/tasks/status-icon'

import { ago } from './ago'
import {
  type BranchPick,
  type BranchRow,
  type BranchSection,
  branchSections,
} from './branch-sections'
import { useNow } from './now'
import { useThreads } from './store'

const ROW =
  'flex h-8 w-full cursor-default items-center gap-2 rounded-md px-2 text-left text-subtle-foreground data-highlighted:bg-hover data-highlighted:text-foreground'
const TAG = 'rounded-xs bg-hover px-1.25 text-[10.5px] text-subtle-foreground'

/** The search and the sections of the branch popover; Tab switches where the agent works. */
export function BranchList({
  search,
  branches,
  loading,
  defaultBranch,
  workIn,
  from,
  named,
  behind,
  onPlace,
  onPick,
}: {
  search: RefObject<HTMLInputElement | null>
  branches: readonly Branch[]
  loading: boolean
  defaultBranch: string
  workIn: WorkIn
  from: string
  named: string | null
  /** How far the default is behind the remote, when that's worth a warning. */
  behind: number | null
  onPlace: () => void
  onPick: (pick: BranchPick) => void
}) {
  const threads = useThreads((state) => state.threads)
  const [query, setQuery] = useState('')
  const [showRemote, setShowRemote] = useState(false)
  const sections = branchSections({
    branches,
    defaultBranch,
    threads,
    workIn,
    query,
    showRemote,
  })
  const created = sections.find((section) => section.value === 'New')?.items[0]

  const pick = (row: BranchRow) =>
    onPick(
      row.kind === 'create'
        ? { from: from === defaultBranch ? null : from, name: row.name }
        : { from: row.branch.name, name: null },
    )

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Tab') {
      event.preventDefault()
      onPlace()
    } else if (event.key === 'Enter' && event.metaKey && created) {
      event.preventDefault()
      pick(created)
    }
  }

  return (
    <Autocomplete.Root
      inline
      open
      mode="none"
      autoHighlight="always"
      items={sections}
      value={query}
      onValueChange={setQuery}
      itemToStringValue={(row: BranchRow) => (row.kind === 'branch' ? row.branch.name : row.name)}
    >
      <div className="flex h-9 items-center gap-2 border-y border-border px-3 text-faint">
        <Icon icon={Search01Icon} />
        <Autocomplete.Input
          ref={search}
          aria-label="Find a branch"
          placeholder={workIn === 'worktree' ? 'Find a branch, or name a new one' : 'Find a branch'}
          onKeyDown={onKeyDown}
          spellCheck={false}
          className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-faint"
        />
      </div>
      {behind !== null && query === '' && (
        <div className="mx-1 mt-1 flex items-start gap-2 rounded-lg bg-attention-tint px-2.5 py-2 text-[12px] text-attention">
          <Icon icon={Alert02Icon} className="mt-0.5" />
          <span className="flex-1">
            Your <span className="font-mono">{defaultBranch}</span> is {behind}{' '}
            {behind === 1 ? 'commit' : 'commits'} behind{' '}
            <span className="font-mono">origin/{defaultBranch}</span>.
          </span>
          <button
            type="button"
            onClick={() => onPick({ from: `origin/${defaultBranch}`, name: null })}
            className="rounded-md bg-hover px-2 py-0.5 whitespace-nowrap text-foreground"
          >
            Use origin/{defaultBranch}
          </button>
        </div>
      )}
      {!loading && sections.length === 0 && (
        <p className="px-4 py-4 text-center text-faint">No branch matches.</p>
      )}
      <Autocomplete.List className="max-h-75 min-h-0 flex-1 overflow-auto p-1 empty:hidden">
        {(section: BranchSection) => (
          <Autocomplete.Group key={section.value} items={section.items}>
            <Autocomplete.GroupLabel className="flex items-center justify-between px-2 pt-2 pb-0.75 text-[11.5px] text-faint">
              {section.value}
              {section.value === 'Threads' && <span>builds on their work</span>}
              {section.folded !== undefined && (
                <button
                  type="button"
                  // Keeps the caret in the search, so keys still reach the list.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => setShowRemote(true)}
                  className="hover:text-foreground"
                >
                  Show {section.folded}
                </button>
              )}
            </Autocomplete.GroupLabel>
            <Autocomplete.Collection>
              {(row: BranchRow) =>
                row.kind === 'create' ? (
                  <Autocomplete.Item
                    key="create"
                    value={row}
                    onClick={() => pick(row)}
                    className={`${ROW} text-primary data-highlighted:text-primary`}
                  >
                    <Icon icon={Add01Icon} />
                    <span className="min-w-0 flex-1 truncate">
                      Start new branch <span className="font-mono text-[12px]">{row.name}</span>{' '}
                      from <span className="font-mono text-[12px]">{from}</span>
                    </span>
                    <span className="text-[11.5px] text-faint">⌘↵</span>
                  </Autocomplete.Item>
                ) : (
                  <BranchItem
                    key={row.branch.name}
                    row={row}
                    chosen={named === null && row.branch.name === from}
                    defaultBranch={defaultBranch}
                    onPick={() => pick(row)}
                  />
                )
              }
            </Autocomplete.Collection>
          </Autocomplete.Group>
        )}
      </Autocomplete.List>
    </Autocomplete.Root>
  )
}

function BranchItem({
  row,
  chosen,
  defaultBranch,
  onPick,
}: {
  row: Extract<BranchRow, { kind: 'branch' }>
  chosen: boolean
  defaultBranch: string
  onPick: () => void
}) {
  const now = useNow()
  const { branch, thread } = row
  const status = thread ? threadStatus(thread) : null
  const behindRemote = branch.name === defaultBranch ? branch.behindRemote : null
  return (
    <Autocomplete.Item value={row} onClick={onPick} className={ROW}>
      {status ? (
        <StatusIcon column={status.column} size="xs" className="mx-0.5" />
      ) : (
        <Icon icon={branch.remote ? CloudIcon : GitBranchIcon} className="text-faint" />
      )}
      <span className="min-w-0 flex-1 truncate">
        {thread ? (
          <>
            {thread.title} <span className="font-mono text-[11.5px] text-faint">{branch.name}</span>
          </>
        ) : (
          <span className="font-mono text-[12px]">{branch.name}</span>
        )}
      </span>
      <span className="flex flex-none items-center gap-1.5 text-[11.5px] text-faint">
        {branch.current && <span className={TAG}>checked out</span>}
        {status?.text && <span className={TAG}>{status.text}</span>}
        {behindRemote !== null && (
          <span className={`${TAG} bg-attention-tint text-attention`}>
            {behindRemote} behind origin
          </span>
        )}
        <Counts
          ahead={branch.ahead}
          behind={branch.name === defaultBranch ? null : branch.behind}
        />
        <span>{ago(branch.committedAt, now)}</span>
        {chosen && <Icon icon={Tick02Icon} className="text-primary" />}
      </span>
    </Autocomplete.Item>
  )
}

/** How far a branch has moved from the default: ↑ its own commits, ↓ ones it lacks. */
function Counts({ ahead, behind }: { ahead: number | null; behind: number | null }) {
  if (!ahead && !behind) return null
  return (
    <span
      className="font-mono text-[11px]"
      aria-label={`${ahead ?? 0} ahead, ${behind ?? 0} behind`}
    >
      {!!ahead && `↑${ahead}`}
      {!!ahead && !!behind && ' '}
      {!!behind && <span className="text-attention">↓{behind}</span>}
    </span>
  )
}
