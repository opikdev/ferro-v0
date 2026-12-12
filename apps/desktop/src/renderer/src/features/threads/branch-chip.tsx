import type { Branches, Project } from '@ferro/protocol'
import { Alert02Icon, ArrowDown01Icon, RefreshIcon } from '@hugeicons/core-free-icons'
import { useRef, useState } from 'react'

import { Icon, IconAction } from '@/components/icon'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useFetched } from '@/features/daemon/use-fetched'
import { cn } from '@/lib/utils'

import { ago } from './ago'
import { BAR_CHIP } from './bar-chip'
import { BranchList } from './branch-list'
import type { BranchPick } from './branch-sections'
import { useNow } from './now'
import { useWorkIn } from './work-in-picker'

/** Opening the popover fetches quietly once the last fetch is older than this. */
const STALE_FETCH_MS = 10 * 60_000

type Fetching = { state: 'idle' } | { state: 'fetching' } | { state: 'failed'; message: string }

/**
 * Which branch a new task starts from (`from main`), or the folder works on (`on main`), beside
 * the chip for where it works. Its popover leads with the default, warns when that's behind the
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
  const { workIn } = useWorkIn(project)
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
        aria-label={
          workIn === 'checkout'
            ? `On ${from}`
            : pick.name
              ? `New branch ${pick.name} from ${from}`
              : `From ${from}`
        }
        className={BAR_CHIP}
      >
        {pick.name && (
          <span className="truncate font-mono text-[12px] text-foreground">{pick.name}</span>
        )}
        {workIn === 'checkout' ? 'on' : 'from'}
        <span className="truncate font-mono text-[12px] text-subtle-foreground">{from}</span>
        {stale && <Icon icon={Alert02Icon} className="text-attention" />}
        <Icon icon={ArrowDown01Icon} />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        // It stays under the chip, off the composer, and its list scrolls in what room there is.
        collisionAvoidance={{ side: 'none' }}
        initialFocus={search}
        className="w-90 gap-0 overflow-hidden p-0"
      >
        <BranchList
          search={search}
          branches={branches}
          loading={data === null}
          defaultBranch={defaultBranch}
          workIn={workIn}
          from={from}
          named={pick.name}
          behind={stale ? behind : null}
          refresh={
            <IconAction
              icon={fetching.state === 'failed' ? Alert02Icon : RefreshIcon}
              label={
                fetching.state === 'fetching'
                  ? 'Fetching…'
                  : fetching.state === 'failed'
                    ? `Couldn't reach the remote: ${fetching.message}`
                    : data?.fetchedAt
                      ? `Fetch now · updated ${ago(data.fetchedAt, now)}`
                      : 'Fetch now'
              }
              className={cn(
                'size-7',
                fetching.state === 'fetching' && '[&_svg]:animate-spin',
                fetching.state === 'failed' && 'text-attention',
              )}
              onClick={() => {
                if (fetching.state !== 'fetching') void fetchNow()
              }}
            />
          }
          onPick={choose}
        />
      </PopoverContent>
    </Popover>
  )
}
