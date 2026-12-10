import { ErrorBoundary } from '@/components/error-boundary'
import { Icon } from '@/components/icon'
import { ChangesView } from '@/features/changes/changes-view'
import { FilesView } from '@/features/files/files-view'
import { DevServerView } from '@/features/terminals/dev-server-view'
import { PreviewView } from '@/features/terminals/preview-view'
import { ShellView } from '@/features/terminals/shell-view'
import { useCurrentThread } from '@/features/threads/store'
import { ThreadView } from '@/features/threads/thread-view'

import { CARD_KINDS, KIND_INFO } from './kinds'
import { useLayout } from './store'
import type { CardKind, Tab } from './tabs'
import type { CardId } from './tree'

export function CardBody({ card, tab }: { card: CardId; tab: Tab }) {
  const thread = useCurrentThread()
  if (tab.kind === null) return <KindPicker card={card} tab={tab} />
  return (
    // Keyed so another thread or kind gets a fresh try.
    <ErrorBoundary key={`${tab.kind}:${thread?.id}`} what="This card">
      <CurrentThreadBody kind={tab.kind} />
    </ErrorBoundary>
  )
}

/** The kinds that show the open thread, or their empty state when none is open. */
function CurrentThreadBody({ kind }: { kind: CardKind }) {
  const thread = useCurrentThread()
  if (!thread) return <EmptyCard kind={kind} />
  switch (kind) {
    case 'thread':
      return <ThreadView key={thread.id} thread={thread} />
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

function EmptyCard({ kind }: { kind: CardKind }) {
  const { icon, empty } = KIND_INFO[kind]

  return (
    <div role="tabpanel" className="grid flex-1 place-items-center p-5 text-center">
      <div className="flex max-w-60 flex-col items-center gap-1">
        <Icon icon={icon} className="mb-1.5 text-muted-foreground" />
        <p className="text-subtle-foreground">{empty.title}</p>
        <p className="text-muted-foreground">{empty.hint}</p>
      </div>
    </div>
  )
}

function KindPicker({ card, tab }: { card: CardId; tab: Tab }) {
  const chooseKind = useLayout((layout) => layout.chooseKind)

  return (
    <div role="tabpanel" className="grid flex-1 place-items-center p-5">
      <div>
        <h2 id={`picker-${tab.id}`} className="mb-3 text-center text-xs text-muted-foreground">
          Open in this card
        </h2>
        <ul aria-labelledby={`picker-${tab.id}`} className="grid grid-cols-[repeat(3,96px)] gap-2">
          {CARD_KINDS.map((kind) => {
            const info = KIND_INFO[kind]
            return (
              <li key={kind}>
                <button
                  type="button"
                  title={info.purpose}
                  onClick={() => chooseKind(card, tab.id, kind)}
                  className="flex h-20 w-full flex-col items-center justify-center gap-2 rounded-lg bg-raised text-[12.5px] text-subtle-foreground outline-none hover:bg-hover hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                >
                  <Icon icon={info.icon} size="lg" />
                  {info.label}
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
