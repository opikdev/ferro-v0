import type { FileChange, Thread } from '@ferro/protocol'
import { CheckmarkCircle02Icon, Comment01Icon, File01Icon } from '@hugeicons/core-free-icons'
import { useState } from 'react'

import { Icon } from '@/components/icon'
import { Segmented } from '@/components/ui/segmented'
import { AGENT_NAMES } from '@/features/agents/names'
import { sendTurn, useThreads } from '@/features/threads/store'
import { cn } from '@/lib/utils'

import { clearComments, setReviewed, useComments, useReview, withComments } from './comments'
import { DiffView } from './diff-view'
import { fingerprint, type ScopeName, useChanges } from './use-changes'

const SCOPES = [
  { value: 'turn', label: 'This turn' },
  { value: 'uncommitted', label: 'Uncommitted' },
  { value: 'branch', label: 'Branch' },
] as const satisfies readonly { value: ScopeName; label: string }[]

const NOTHING: Record<ScopeName, string> = {
  turn: 'This turn changed no files.',
  uncommitted: 'Everything is committed.',
  branch: 'The branch has no changes yet.',
}

/** A Changes card's body: the thread's diff, reviewed file by file. */
export function ChangesView({ thread }: { thread: Thread }) {
  const transcript = useThreads((state) => state.transcripts[thread.id])
  const lastTurn = transcript?.turns.at(-1)
  const [scope, setScope] = useState<ScopeName>('turn')
  const changes = useChanges(thread.id, scope, lastTurn?.id, transcript?.seq ?? 0)
  const [chosen, setChosen] = useState<string | null>(null)
  const comments = useComments(thread.id)
  const reviewed = useReview((state) => state.reviewed[thread.id])
  const files = changes.state === 'ready' ? changes.value : []
  const file = files.find((each) => each.path === chosen) ?? files[0]
  const totals = files.reduce(
    (sum, each) => ({ added: sum.added + each.added, removed: sum.removed + each.removed }),
    { added: 0, removed: 0 },
  )
  const running = lastTurn?.status === 'running'

  const sendComments = async () => {
    if (await sendTurn(thread.id, withComments('', comments))) clearComments(thread.id)
  }

  return (
    <div role="tabpanel" className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-none flex-wrap items-center gap-2 px-3.5 pt-0.5 pb-2.5">
        <Segmented label="Changes to show" value={scope} options={SCOPES} onChange={setScope} />
        <span className="flex-1" />
        {files.length > 0 && (
          <span className="font-mono text-[12px] tracking-normal">
            <span className="text-primary">+{totals.added}</span>{' '}
            <span className="text-destructive">−{totals.removed}</span>
          </span>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-3.5 pb-3.5">
        {changes.state === 'loading' && <Quiet>Reading the changes…</Quiet>}
        {changes.state === 'failed' && <Quiet>{changes.message}</Quiet>}
        {changes.state === 'ready' && files.length === 0 && <Quiet>{NOTHING[scope]}</Quiet>}
        {files.length > 0 && (
          <ul aria-label="Changed files" className="mb-2.5 flex flex-col gap-px">
            {files.map((each) => (
              <li key={each.path}>
                <FileRow
                  file={each}
                  chosen={each === file}
                  review={reviewState(each, reviewed?.[reviewKey(scope, each.path)])}
                  onChoose={() => setChosen(each.path)}
                />
              </li>
            ))}
          </ul>
        )}
        {file && (
          <DiffView
            key={file.path}
            thread={thread.id}
            file={file}
            comments={comments.filter((comment) => comment.path === file.path)}
          />
        )}
      </div>
      {(file || comments.length > 0) && (
        <div className="flex flex-none flex-wrap items-center gap-1.5 border-t border-border px-3.5 py-2.5">
          {comments.length > 0 && !running && (
            <button
              type="button"
              onClick={() => void sendComments()}
              className="inline-flex h-7.5 items-center gap-1.5 rounded-md bg-primary px-3 text-[12.5px] font-medium text-primary-foreground outline-none hover:bg-primary-hover focus-visible:ring-1 focus-visible:ring-ring"
            >
              <Icon icon={Comment01Icon} />
              Send {comments.length === 1 ? '1 comment' : `${comments.length} comments`} to{' '}
              {AGENT_NAMES[thread.runtime]}
            </button>
          )}
          {comments.length > 0 && running && (
            <span className="text-[12px] text-muted-foreground">
              {comments.length === 1 ? 'Your comment goes' : 'Your comments go'} with your next
              message.
            </span>
          )}
          {file && (
            <ReviewButton
              reviewed={reviewState(file, reviewed?.[reviewKey(scope, file.path)]) === 'reviewed'}
              onToggle={(on) =>
                setReviewed(thread.id, reviewKey(scope, file.path), on ? fingerprint(file) : null)
              }
            />
          )}
        </div>
      )}
    </div>
  )
}

type ReviewState = 'unreviewed' | 'reviewed' | 'changedSince'

/** A file reviewed in one view of the changes isn't reviewed in another. */
function reviewKey(scope: ScopeName, path: string): string {
  return `${scope}:${path}`
}

function reviewState(file: FileChange, marked: string | undefined): ReviewState {
  if (marked === undefined) return 'unreviewed'
  return marked === fingerprint(file) ? 'reviewed' : 'changedSince'
}

function FileRow({
  file,
  chosen,
  review,
  onChoose,
}: {
  file: FileChange
  chosen: boolean
  review: ReviewState
  onChoose: () => void
}) {
  const slash = file.path.lastIndexOf('/')
  return (
    <button
      type="button"
      aria-current={chosen}
      onClick={onChoose}
      className={cn(
        'flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[12.5px] text-subtle-foreground outline-none hover:bg-hover focus-visible:ring-1 focus-visible:ring-ring',
        chosen && 'bg-raised text-foreground',
      )}
    >
      <Icon
        icon={review === 'reviewed' ? CheckmarkCircle02Icon : File01Icon}
        className={cn(review === 'reviewed' && 'text-primary')}
      />
      <span className="min-w-0 flex-1 truncate">
        {slash >= 0 && (
          <span className="text-muted-foreground">{file.path.slice(0, slash + 1)}</span>
        )}
        {file.path.slice(slash + 1)}
      </span>
      {review === 'changedSince' && (
        <span title="Changed since you reviewed it" className="size-1.5 rounded-full bg-primary" />
      )}
      <span className="font-mono text-[11.5px] tracking-normal whitespace-nowrap">
        <span className="text-primary">+{file.added}</span>{' '}
        <span className="text-destructive">−{file.removed}</span>
      </span>
    </button>
  )
}

function ReviewButton({
  reviewed,
  onToggle,
}: {
  reviewed: boolean
  onToggle: (reviewed: boolean) => void
}) {
  return (
    <button
      type="button"
      aria-pressed={reviewed}
      onClick={() => onToggle(!reviewed)}
      className="inline-flex h-7.5 items-center gap-1.5 rounded-md px-3 text-[12.5px] text-subtle-foreground outline-none hover:bg-hover hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring aria-pressed:text-primary"
    >
      <Icon icon={CheckmarkCircle02Icon} />
      {reviewed ? 'Reviewed' : 'Mark file reviewed'}
    </button>
  )
}

function Quiet({ children }: { children: string }) {
  return <p className="py-6 text-center text-muted-foreground">{children}</p>
}
