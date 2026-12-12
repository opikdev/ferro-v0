import type { BranchCommit, ThreadId } from '@ferro/protocol'
import { ArrowDown01Icon } from '@hugeicons/core-free-icons'
import { type MouseEvent, useState } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { Item, ItemDescription, ItemTitle } from '@/components/ui/item'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ago, when } from '@/features/threads/ago'
import { cn } from '@/lib/utils'

import type { CommitRange } from './selection'
import { useCommits } from './use-changes'

const SHORT_SHA = 7

interface CommitsPickerProps {
  thread: ThreadId
  /** The commits shown now, when the card shows commits. */
  chosen: CommitRange | null
  onChoose: (range: CommitRange) => void
}

/** Narrows the changes to one commit on the branch, or a run of them with ⇧. */
export function CommitsPicker({ thread, chosen, onChoose }: CommitsPickerProps) {
  const [open, setOpen] = useState(false)
  const [now, setNow] = useState(Date.now)
  const commits = useCommits(thread, open || chosen !== null, 0)
  const list = commits.state === 'ready' ? commits.value : []
  const picked = chosen ? pickedIndexes(list, chosen) : null
  const label = triggerLabel(list, chosen, picked)

  const choose = (index: number, event: MouseEvent) => {
    const commit = list[index]
    if (!commit) return
    const anchorIndex = event.shiftKey ? picked?.[0] : undefined
    const anchor = anchorIndex === undefined ? undefined : list[anchorIndex]
    if (anchor && anchorIndex !== undefined) {
      // The list is newest first, so the later index is the older commit.
      const [older, newer] = index > anchorIndex ? [commit, anchor] : [anchor, commit]
      onChoose({ first: older.sha, last: newer.sha })
    } else {
      onChoose({ first: commit.sha, last: commit.sha })
    }
    setOpen(false)
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setNow(Date.now())
        setOpen(next)
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            className={cn(
              'h-7 gap-1 rounded-[7px] px-2 text-[12px] font-normal text-faint hover:text-foreground aria-expanded:text-foreground',
              chosen && 'bg-raised text-foreground',
            )}
          />
        }
      >
        <span className="max-w-48 truncate">{label}</span>
        <Icon icon={ArrowDown01Icon} size="xs" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-88 gap-0 p-1">
        {commits.state === 'loading' && <Quiet>Reading the commits…</Quiet>}
        {commits.state === 'failed' && <Quiet>{commits.message}</Quiet>}
        {commits.state === 'ready' && list.length === 0 && (
          <Quiet>The branch has no commits of its own yet.</Quiet>
        )}
        {list.length > 0 && (
          <ul aria-label="Commits on the branch" className="flex flex-col">
            {list.map((commit, index) => (
              <li key={commit.sha}>
                <CommitRow
                  commit={commit}
                  now={now}
                  picked={picked !== null && index >= picked[0] && index <= picked[1]}
                  onClick={(event) => choose(index, event)}
                />
              </li>
            ))}
          </ul>
        )}
        {list.length > 1 && (
          <p className="px-2 pt-1.5 pb-1 text-[11.5px] text-faint">
            ⇧-click to pick a run of commits
          </p>
        )}
      </PopoverContent>
    </Popover>
  )
}

/** Where the chosen commits sit in the list, newest first: `[newest, oldest]`. */
function pickedIndexes(list: readonly BranchCommit[], range: CommitRange): [number, number] | null {
  const first = list.findIndex((commit) => commit.sha === range.first)
  const last = list.findIndex((commit) => commit.sha === range.last)
  if (first < 0 || last < 0) return null
  return [Math.min(first, last), Math.max(first, last)]
}

function triggerLabel(
  list: readonly BranchCommit[],
  chosen: CommitRange | null,
  picked: [number, number] | null,
): string {
  if (!chosen) return 'Commits'
  if (!picked) return chosen.first === chosen.last ? chosen.first.slice(0, SHORT_SHA) : 'Commits'
  const count = picked[1] - picked[0] + 1
  return count === 1 ? (list[picked[0]]?.subject ?? 'Commit') : `${count} commits`
}

function CommitRow({
  commit,
  now,
  picked,
  onClick,
}: {
  commit: BranchCommit
  now: number
  picked: boolean
  onClick: (event: MouseEvent) => void
}) {
  return (
    <Item
      // oxlint-disable-next-line jsx-a11y/control-has-associated-label -- The kit part renders the content into this button.
      render={<button type="button" />}
      aria-pressed={picked}
      onClick={onClick}
      className={cn(
        'grid w-full grid-cols-[1fr_auto] gap-x-2 gap-y-0 rounded-md border-0 px-2 py-1.5 text-left text-[13px] hover:bg-hover',
        picked && 'bg-selected',
      )}
    >
      <ItemTitle className="block w-auto truncate text-[12.5px] leading-normal font-normal text-foreground">
        {commit.subject}
      </ItemTitle>
      <span className="font-mono text-[11px] tracking-normal whitespace-nowrap">
        <span className="text-primary">+{commit.added}</span>{' '}
        <span className="text-destructive">−{commit.removed}</span>
      </span>
      <ItemDescription className="line-clamp-none truncate text-[11.5px] leading-normal text-faint">
        <span className="font-mono tracking-normal">{commit.sha.slice(0, SHORT_SHA)}</span> ·{' '}
        {commit.author} · <span title={when(commit.time)}>{ago(commit.time, now)}</span>
      </ItemDescription>
    </Item>
  )
}

function Quiet({ children }: { children: string }) {
  return (
    <Empty className="flex-none p-2 py-3">
      <EmptyDescription>{children}</EmptyDescription>
    </Empty>
  )
}
