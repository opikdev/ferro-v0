import type { Thread } from '@ferro/protocol'
import { Message01Icon } from '@hugeicons/core-free-icons'
import { useMemo } from 'react'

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
import { BoardView } from '@/features/tasks/board-view'
import { DevServerView } from '@/features/terminals/dev-server-view'
import { PreviewView } from '@/features/terminals/preview-view'
import { ShellView } from '@/features/terminals/shell-view'
import { NewThread } from '@/features/threads/new-thread'
import { useInPlainFolder, useThread, useThreads } from '@/features/threads/store'
import { ThreadView } from '@/features/threads/thread-view'

import { KIND_INFO, WORKTREE_KINDS } from './kinds'
import { threadOfTab } from './layout'
import { Picker } from './picker'
import { PlaceContext } from './place'
import { useLayout } from './store'
import { type CardKind, isDraft, PICKER, type Tab } from './tabs'
import type { CardId } from './tree'

interface CardBodyProps {
  card: CardId
  tab: Tab
}

/** What one tab shows, told which card and tab it is in. */
export function CardBody({ card, tab }: CardBodyProps) {
  const place = useMemo(() => ({ card, tab: tab.id }), [card, tab.id])
  return (
    <PlaceContext value={place}>
      <TabContent card={card} tab={tab} />
    </PlaceContext>
  )
}

function TabContent({ card, tab }: CardBodyProps) {
  const id = useLayout((layout) => threadOfTab(layout, tab))
  const thread = useThread(id)
  const loaded = useThreads((state) => state.loaded)
  if (tab.kind === null) return <Picker card={card} tab={tab} />
  if (isDraft(tab)) return <NewThread />
  if (!thread) {
    if (id !== null && !loaded) return <Loading />
    if (id !== null && tab.ref !== 'follow') return <GoneThread card={card} tab={tab} />
    return <EmptyCard kind={tab.kind} />
  }
  return (
    // Keyed so another thread or kind gets a fresh try.
    <ErrorBoundary key={`${tab.kind}:${thread.id}`} what="This card">
      <KindView kind={tab.kind} thread={thread} />
    </ErrorBoundary>
  )
}

function KindView({ kind, thread }: { kind: CardKind; thread: Thread }) {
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
    case 'thread':
      return <ThreadView key={thread.id} thread={thread} />
    case 'board':
      return <BoardView thread={thread} />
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

function EmptyCard({ kind, hint }: { kind: CardKind; hint?: string }) {
  const { icon, empty } = KIND_INFO[kind]

  return (
    <div role="tabpanel" className="grid flex-1 place-items-center p-5 text-center">
      <div className="flex max-w-60 flex-col items-center gap-1">
        <Icon icon={icon} className="mb-1.5 text-muted-foreground" />
        <p className="text-subtle-foreground">{empty.title}</p>
        <p className="text-muted-foreground">{hint ?? empty.hint}</p>
      </div>
    </div>
  )
}

/** Until the threads arrive, a bound tab can't tell a slow list from a thread that's gone. */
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

function GoneThread({ card, tab }: CardBodyProps) {
  const setTab = useLayout((layout) => layout.setTab)
  const closeTab = useLayout((layout) => layout.closeTab)

  return (
    <Empty role="tabpanel">
      <EmptyHeader>
        <EmptyMedia>
          <Icon icon={Message01Icon} />
        </EmptyMedia>
        <EmptyTitle>This thread is gone</EmptyTitle>
        <EmptyDescription>It was deleted or archived.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button size="pick" variant="secondary" onClick={() => setTab(card, tab.id, PICKER)}>
          Pick another thread
        </Button>
        <Button size="pick" variant="ghost" onClick={() => closeTab(card, tab.id)}>
          Close tab
        </Button>
      </EmptyContent>
    </Empty>
  )
}
