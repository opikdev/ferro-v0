import type { Branch, WorkIn } from '@ferro/protocol'
import {
  Add01Icon,
  Alert02Icon,
  CloudIcon,
  GitBranchIcon,
  Tick02Icon,
} from '@hugeicons/core-free-icons'
import { type ReactNode, type RefObject, useState } from 'react'

import { Icon } from '@/components/icon'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Empty, EmptyDescription } from '@/components/ui/empty'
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
  'h-8 gap-2 px-2 text-subtle-foreground data-selected:bg-hover data-selected:text-foreground'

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
    <Command
      shouldFilter={false}
      label="Branches"
      className="rounded-none! bg-transparent p-0 *:data-[slot=command-input-wrapper]:h-10 *:data-[slot=command-input-wrapper]:pr-1.5"
    >
      <CommandInput
        ref={search}
        aria-label="Find a branch"
        placeholder={workIn === 'worktree' ? 'Find a branch, or name a new one' : 'Find a branch'}
        spellCheck={false}
        value={query}
        onValueChange={setQuery}
      >
        {refresh}
      </CommandInput>
      {behind !== null && query === '' && (
        <Alert className="mx-1 mt-1 w-auto gap-x-2 rounded-lg border-0 bg-attention-tint px-2.5 py-2 text-attention shadow-none [&>svg]:size-3.5">
          <Icon icon={Alert02Icon} className="mt-0.5" />
          <AlertDescription className="text-[12px] text-attention">
            Your <span className="font-mono">{defaultBranch}</span> is {behind}{' '}
            {behind === 1 ? 'commit' : 'commits'} behind{' '}
            <span className="font-mono">origin/{defaultBranch}</span>.
          </AlertDescription>
          <Button
            size="xs"
            variant="secondary"
            onClick={() => onPick({ from: `origin/${defaultBranch}`, name: null })}
            className="h-auto rounded-md bg-hover px-2 py-0.5 text-[12px] font-normal whitespace-nowrap text-foreground"
          >
            Use origin/{defaultBranch}
          </Button>
        </Alert>
      )}
      {!loading && sections.length === 0 && (
        <Empty className="flex-none p-4">
          <EmptyDescription className="text-[13px] text-faint">No branch matches.</EmptyDescription>
        </Empty>
      )}
      <ScrollArea fade className="max-h-75 flex-[0_1_auto]">
        <CommandList className="max-h-none overflow-visible p-1 empty:hidden">
          {sections.map((section: BranchSection) => (
            <CommandGroup
              key={section.value}
              heading={section.value !== 'New' ? section.value : undefined}
              className="p-0 **:[[cmdk-group-heading]]:px-2 **:[[cmdk-group-heading]]:pt-2 **:[[cmdk-group-heading]]:pb-0.75 **:[[cmdk-group-heading]]:text-[11.5px] **:[[cmdk-group-heading]]:font-normal **:[[cmdk-group-heading]]:text-faint"
            >
              {section.items.map((row: BranchRow) =>
                row.kind === 'create' ? (
                  <CommandItem
                    key="create"
                    value={`${section.value}:create`}
                    onSelect={() => pick(row)}
                    className={ROW}
                  >
                    <Icon icon={Add01Icon} />
                    <span className="min-w-0 flex-1 truncate">
                      Create <span className="font-mono text-[12px]">{row.name}</span> from{' '}
                      <span className="font-mono text-[12px]">{from}</span>
                    </span>
                  </CommandItem>
                ) : (
                  <BranchItem
                    key={row.branch.name}
                    value={`${section.value}:${row.branch.name}`}
                    row={row}
                    chosen={named === null && row.branch.name === from}
                    onPick={() => pick(row)}
                  />
                ),
              )}
            </CommandGroup>
          ))}
        </CommandList>
      </ScrollArea>
      {more > 0 && (
        <Button
          variant="ghost"
          // Keeps the caret in the search, so keys still reach the list.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setShowAll(true)}
          className="mx-1 mb-1 h-auto justify-start px-2 py-1.5 text-left text-[12px] font-normal text-faint"
        >
          {more} more — type to find them, or show all
        </Button>
      )}
    </Command>
  )
}

function BranchItem({
  value,
  row,
  chosen,
  onPick,
}: {
  value: string
  row: Extract<BranchRow, { kind: 'branch' }>
  chosen: boolean
  onPick: () => void
}) {
  const now = useNow()
  const { branch, thread } = row
  const status = thread ? threadStatus(thread) : null
  return (
    <CommandItem value={value} onSelect={onPick} className={ROW}>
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
    </CommandItem>
  )
}
