import type { Thread, ThreadId } from '@ferro/protocol'
import { Message01Icon } from '@hugeicons/core-free-icons'
import { type ReactNode, useMemo } from 'react'

import { ErrorBoundary } from '@/components/error-boundary'
import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { ChangesView } from '@/features/changes/changes-view'
import { FilesView } from '@/features/files/files-view'
import { PreviewView } from '@/features/preview/preview-view'
import { BoardView } from '@/features/tasks/board-view'
import { DevServerView } from '@/features/terminals/dev-server-view'
import { ShellView } from '@/features/terminals/shell-view'
import { NewThread } from '@/features/threads/new-thread'
import { newThread, useInPlainFolder, useThread, useThreads } from '@/features/threads/store'
import { ThreadView } from '@/features/threads/thread-view'

import { type Slot, THREAD_CARD } from './columns'
import { KIND_INFO, WORKTREE_KINDS } from './kinds'
import { PlaceContext } from './place'
import { useLayout } from './store'
import type { Tab, TabId, ToolKind } from './tabs'
import { ToolPicker } from './tool-picker'
import type { CardId } from './tree'

/** Gives what's inside the column, card and tab it's drawn in. */
function Placed({
  slot,
  card,
  tab,
  children,
}: {
  slot: Slot
  card: CardId
  tab: TabId | null
  children: ReactNode
}) {
  const place = useMemo(() => ({ slot, card, tab }), [slot, card, tab])
  return <PlaceContext value={place}>{children}</PlaceContext>
}

/** The thread card's body: the conversation, or the new-thread composer. */
export function ThreadBody({ slot, thread: id }: { slot: Slot; thread: ThreadId | null }) {
  const thread = useThread(id)
  const loaded = useThreads((state) => state.loaded)
  let body: ReactNode
  if (id === null) body = <NewThread />
  else if (thread) body = <ThreadView key={thread.id} thread={thread} />
  else body = loaded ? <GoneThread slot={slot} /> : <Loading />
  return (
    <Placed slot={slot} card={THREAD_CARD} tab={null}>
      {body}
    </Placed>
  )
}

/** What one tool tab shows, for its column's thread or, on the new-thread screen, every project. */
export function ToolBody({
  slot,
  card,
  tab,
  thread: id,
}: {
  slot: Slot
  card: CardId
  tab: Tab
  thread: ThreadId | null
}) {
  const thread = useThread(id)
  const loaded = useThreads((state) => state.loaded)
  let body: ReactNode
  if (tab.kind === null)
    body = <ToolPicker slot={slot} card={card} tab={tab} thread={thread ?? null} />
  else if (id === null) body = null
  else if (!thread) body = loaded ? <EmptyCard kind={tab.kind} /> : <Loading />
  else
    body = (
      // Keyed so another thread or kind gets a fresh try.
      <ErrorBoundary key={`${tab.kind}:${thread.id}`} what="This card">
        <KindView kind={tab.kind} thread={thread} />
      </ErrorBoundary>
    )
  return (
    <Placed slot={slot} card={card} tab={tab.id}>
      {body}
    </Placed>
  )
}

function KindView({ kind, thread }: { kind: ToolKind; thread: Thread }) {
  const plain = useInPlainFolder(thread)
  if (plain && kind === 'changes') {
    return (
      <EmptyCard kind={kind} hint="The folder isn't in git, so there are no changes to show." />
    )
  }
  if (thread.kind === 'goal' && WORKTREE_KINDS.has(kind)) {
    return <EmptyCard kind={kind} hint="A goal has no worktree; each of its tasks has one." />
  }
  switch (kind) {
    case 'board':
      return <BoardView scope={thread} />
    case 'changes':
      return <ChangesView key={thread.id} thread={thread} />
    case 'files':
      return <FilesView key={thread.id} thread={thread} />
    case 'shell':
      return <ShellView key={thread.id} thread={thread} />
    case 'devServer':
      return <DevServerView key={thread.id} thread={thread} />
    case 'preview':
      return <PreviewView key={thread.id} thread={thread} />
  }
}

function EmptyCard({ kind, hint }: { kind: ToolKind; hint?: string }) {
  const { icon, empty } = KIND_INFO[kind]

  return (
    <Empty role="tabpanel" className="rounded-none text-wrap">
      <EmptyHeader className="max-w-60">
        <EmptyMedia className="text-muted-foreground">
          <Icon icon={icon} />
        </EmptyMedia>
        <EmptyTitle className="text-subtle-foreground">{empty.title}</EmptyTitle>
        <EmptyDescription className="text-[13px]">{hint ?? empty.hint}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}

/** Until the threads arrive, a column can't tell a slow list from a thread that's gone. */
function Loading() {
  return (
    <div role="tabpanel" aria-busy className="flex flex-1 flex-col gap-3 p-6">
      <span className="sr-only">Loading…</span>
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className="h-4 w-1/2" />
    </div>
  )
}

function GoneThread({ slot }: { slot: Slot }) {
  const two = useLayout((layout) => layout.columns.length > 1)
  const closeColumn = useLayout((layout) => layout.closeColumn)

  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icon icon={Message01Icon} size="md" />
        </EmptyMedia>
        <EmptyTitle>This thread is gone</EmptyTitle>
        <EmptyDescription>It was deleted or archived.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button size="pick" variant="secondary" onClick={() => newThread()}>
          New thread
        </Button>
        {two && (
          <Button size="pick" variant="ghost" onClick={() => closeColumn(slot)}>
            Close column
          </Button>
        )}
      </EmptyContent>
    </Empty>
  )
}
