import type { Branches, Project, WorkIn } from '@ferro/protocol'
import {
  Alert02Icon,
  ArrowDown01Icon,
  GitForkIcon,
  LaptopIcon,
  RefreshIcon,
} from '@hugeicons/core-free-icons'
import { useRef, useState } from 'react'

import { Icon } from '@/components/icon'
import { Kbd } from '@/components/ui/kbd'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useFetched } from '@/features/daemon/use-fetched'
import { chooseWorkIn } from '@/features/line/store'
import { cn } from '@/lib/utils'

import { ago } from './ago'
import { BAR_CHIP } from './bar-chip'
import { BranchList } from './branch-list'
import type { BranchPick } from './branch-sections'
import { useNow } from './now'
import { openThread } from './store'
import { useWorkIn } from './work-in-picker'

/** Opening the popover fetches quietly once the last fetch is older than this. */
const STALE_FETCH_MS = 10 * 60_000

type Fetching = { state: 'idle' } | { state: 'fetching' } | { state: 'failed'; message: string }

/**
 * Where a new task's agent works and from which branch, as one chip: a worktree from `main`, or
 * the checkout on its branch. Its popover leads with the default, warns when that's behind the
 * remote, and starts a branch named by the search.
 */
export function BranchChip({
  project,
  pick,
  onPick,
}: {
  project: Project
  pick: BranchPick
  onPick: (pick: BranchPick) => void
}) {
  const { workIn, holder } = useWorkIn(project)
  const [open, setOpen] = useState(false)
  const search = useRef<HTMLInputElement>(null)
  const [fetching, setFetching] = useState<Fetching>({ state: 'idle' })
  const [fetched, setFetched] = useState<{ project: string; value: Branches } | null>(null)
  const listed = useFetched(
    project.id,
    () => window.ferro.request('project.branches', { project: project.id }),
    0,
  )
  const now = useNow()
  const data =
    fetched?.project === project.id ? fetched.value : listed.state === 'ready' ? listed.value : null
  const branches = data?.branches ?? []
  const defaultBranch = project.defaultBranch ?? ''
  const fallback =
    workIn === 'checkout'
      ? (branches.find((each) => each.current)?.name ?? defaultBranch)
      : defaultBranch
  const from = pick.from ?? fallback
  const behind = branches.find((each) => each.name === defaultBranch)?.behindRemote ?? null
  const stale = workIn === 'worktree' && pick.name === null && from === defaultBranch && !!behind

  const fetchNow = async () => {
    setFetching({ state: 'fetching' })
    try {
      const value = await window.ferro.request('project.fetch', { project: project.id })
      setFetched({ project: project.id, value })
      setFetching({ state: 'idle' })
    } catch (error) {
      setFetching({
        state: 'failed',
        message: error instanceof Error ? error.message : String(error),
      })
    }
  }

  const place = (next: WorkIn) => {
    if (next === workIn || (next === 'checkout' && holder)) return
    chooseWorkIn(next)
    // A thread's branch or a new name has no meaning in the checkout, nor the checkout's branch
    // in a worktree.
    onPick({ from: null, name: null })
  }

  const choose = (next: BranchPick) => {
    onPick(next)
    setOpen(false)
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        const last = data?.fetchedAt ?? null
        if (next && fetching.state !== 'fetching' && (last === null || now - last > STALE_FETCH_MS))
          void fetchNow()
      }}
    >
      <PopoverTrigger
        aria-label={workIn === 'checkout' ? `Checkout on ${from}` : `New worktree from ${from}`}
        className={BAR_CHIP}
      >
        <Icon icon={workIn === 'checkout' ? LaptopIcon : GitForkIcon} />
        {workIn === 'checkout' && 'on'}
        <span className="truncate font-mono text-[12px] text-subtle-foreground">
          {pick.name ?? from}
        </span>
        {stale && <Icon icon={Alert02Icon} className="text-attention" />}
        <Icon icon={ArrowDown01Icon} />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        // It stays under the chip, off the composer, and its list scrolls in what room there is.
        collisionAvoidance={{ side: 'none' }}
        initialFocus={search}
        className="w-95 gap-0 overflow-hidden p-0"
      >
        <ToggleGroup
          aria-label="Works in"
          value={[workIn]}
          onValueChange={(pressed) => {
            const next = pressed.find((each): each is WorkIn => each !== workIn)
            if (next) place(next)
          }}
          className="m-2 flex w-auto bg-background"
        >
          <ToggleGroupItem
            value="worktree"
            className="flex h-7.5 flex-1 items-center justify-center gap-1.5 text-[13px]"
          >
            <Icon icon={GitForkIcon} />
            New worktree
          </ToggleGroupItem>
          <ToggleGroupItem
            value="checkout"
            disabled={holder !== undefined}
            className="flex h-7.5 flex-1 items-center justify-center gap-1.5 text-[13px] data-disabled:opacity-45"
          >
            <Icon icon={LaptopIcon} />
            Current checkout
          </ToggleGroupItem>
        </ToggleGroup>
        {holder && (
          <div className="mx-2 mb-2 flex items-center gap-2 rounded-lg bg-hover py-1.5 pr-1.5 pl-2.5 text-[12px] text-subtle-foreground">
            <Icon icon={LaptopIcon} />
            <span className="min-w-0 flex-1">“{holder.title}” works in your checkout now.</span>
            <button
              type="button"
              onClick={() => openThread(holder.id)}
              className="rounded-md bg-selected px-2 py-0.5 text-foreground"
            >
              Open it
            </button>
          </div>
        )}
        {workIn === 'checkout' && (
          <p className="px-3 pb-2 text-[12px] text-faint">
            Switches your checkout to the branch. One thread at a time, no workflow.
          </p>
        )}
        <BranchList
          search={search}
          branches={branches}
          loading={data === null}
          defaultBranch={defaultBranch}
          workIn={workIn}
          from={from}
          named={pick.name}
          behind={stale ? behind : null}
          onPlace={() => place(workIn === 'worktree' ? 'checkout' : 'worktree')}
          onPick={choose}
        />
        <div className="flex items-center gap-2 border-t border-border px-3 py-1.75 text-[11.5px] text-faint">
          <button
            type="button"
            disabled={fetching.state === 'fetching'}
            onClick={() => void fetchNow()}
            className="flex items-center gap-1.25 text-subtle-foreground hover:text-foreground disabled:opacity-60"
          >
            <Icon
              icon={RefreshIcon}
              size="xs"
              className={cn(fetching.state === 'fetching' && 'animate-spin')}
            />
            Fetch
          </button>
          <span
            className="min-w-0 truncate"
            title={fetching.state === 'failed' ? fetching.message : undefined}
          >
            {fetching.state === 'fetching'
              ? 'Fetching…'
              : fetching.state === 'failed'
                ? "Couldn't reach the remote"
                : data?.fetchedAt
                  ? `Updated ${ago(data.fetchedAt, now)}`
                  : 'Never fetched'}
          </span>
          <span className="flex-1" />
          {!holder && (
            <span className="flex items-center gap-1.5">
              <Kbd>Tab</Kbd>worktree / checkout
            </span>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
