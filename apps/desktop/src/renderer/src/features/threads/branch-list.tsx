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
import { type ReactNode, type RefObject, useState } from 'react'

import { Icon } from '@/components/icon'
import { ScrollArea } from '@/components/ui/scroll-area'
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
/** The search and the sections of the branch popover. */
export function BranchList({
  search,
  branches,
  loading,
  defaultBranch,
  workIn,
  from,
  named,
  behind,
  refresh,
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
  /** The way to fetch now, at the end of the search row. */
  refresh: ReactNode
  onPick: (pick: BranchPick) => void
}) {
  const threads = useThreads((state) => state.threads)
  const [query, setQuery] = useState('')
  const [showAll, setShowAll] = useState(false)
  const { sections, more } = branchSections({
    branches,
    defaultBranch,
    threads,
    workIn,
    query,
    showAll,
  })

  const pick = (row: BranchRow) =>
    onPick(
      row.kind === 'create'
        ? { from: from === defaultBranch ? null : from, name: row.name }
        : { from: row.branch.name, name: null },
    )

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
      <div className="flex h-10 items-center gap-2 border-b border-border pr-1.5 pl-3 text-faint">
        <Icon icon={Search01Icon} />
        <Autocomplete.Input
          ref={search}
          aria-label="Find a branch"
          placeholder={workIn === 'worktree' ? 'Find a branch, or name a new one' : 'Find a branch'}
          spellCheck={false}
          className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-faint"
        />
        {refresh}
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
      <ScrollArea fade className="max-h-75 flex-[0_1_auto]">
        <Autocomplete.List className="p-1 empty:hidden">
          {(section: BranchSection) => (
            <Autocomplete.Group key={section.value} items={section.items}>
              {section.value !== 'New' && (
                <Autocomplete.GroupLabel className="px-2 pt-2 pb-0.75 text-[11.5px] text-faint">
                  {section.value}
                </Autocomplete.GroupLabel>
              )}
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
                        Create <span className="font-mono text-[12px]">{row.name}</span> from{' '}
                        <span className="font-mono text-[12px]">{from}</span>
                      </span>
                    </Autocomplete.Item>
                  ) : (
                    <BranchItem
                      key={row.branch.name}
                      row={row}
                      chosen={named === null && row.branch.name === from}
                      onPick={() => pick(row)}
                    />
                  )
                }
              </Autocomplete.Collection>
            </Autocomplete.Group>
          )}
        </Autocomplete.List>
      </ScrollArea>
      {more > 0 && (
        <button
          type="button"
          // Keeps the caret in the search, so keys still reach the list.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setShowAll(true)}
          className="mx-1 mb-1 rounded-md px-2 py-1.5 text-left text-[12px] text-faint hover:bg-hover hover:text-foreground"
        >
          {more} more — type to find them, or show all
        </button>
      )}
    </Autocomplete.Root>
  )
}

function BranchItem({
  row,
  chosen,
  onPick,
}: {
  row: Extract<BranchRow, { kind: 'branch' }>
  chosen: boolean
  onPick: () => void
}) {
  const now = useNow()
  const { branch, thread } = row
  const status = thread ? threadStatus(thread) : null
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
        <span>{ago(branch.committedAt, now)}</span>
        <Icon icon={Tick02Icon} className={chosen ? 'text-primary' : 'invisible'} />
      </span>
    </Autocomplete.Item>
  )
}
