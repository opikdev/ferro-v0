import type { Thread } from '@ferro/protocol'
import { ArrowDown01Icon, Loading03Icon } from '@hugeicons/core-free-icons'
import { useState } from 'react'

import { Icon } from '@/components/icon'
import { ago } from '@/features/threads/ago'
import { type Group, GROUPS, grouped } from '@/features/threads/groups'
import { ProjectTile } from '@/features/threads/project-tile'
import { openThread, projectOf, useThreads } from '@/features/threads/store'
import { cn } from '@/lib/utils'

/** Threads by what they need from the user; finished ones start folded away. */
export function ThreadList() {
  const threads = useThreads((state) => state.threads)
  const [folded, setFolded] = useState<Record<Group, boolean>>({
    needsYou: false,
    working: false,
    done: false,
  })

  if (threads.length === 0) {
    return (
      <div className="px-2 pt-2">
        <p className="text-subtle-foreground">No threads yet</p>
        <p className="text-muted-foreground">Start one with New thread, ⌘N.</p>
      </div>
    )
  }

  const groups = grouped(threads)
  return GROUPS.filter(({ id }) => groups[id].length > 0).map(({ id, label }) => (
    <section key={id} aria-label={label} className="mt-2.5 first:mt-0">
      <button
        type="button"
        aria-expanded={!folded[id]}
        onClick={() => setFolded({ ...folded, [id]: !folded[id] })}
        className="flex h-6.5 w-full items-center gap-1.5 px-2 text-[12px] text-muted-foreground outline-none hover:text-subtle-foreground focus-visible:text-subtle-foreground"
      >
        {label}
        <span className="rounded-full bg-raised px-1.5 text-[11px] leading-4.25 text-subtle-foreground tabular-nums">
          {groups[id].length}
        </span>
        <Icon
          icon={ArrowDown01Icon}
          className={cn('ml-auto transition-transform duration-200', folded[id] && '-rotate-90')}
        />
      </button>
      {!folded[id] && groups[id].map((thread) => <ThreadRow key={thread.id} thread={thread} />)}
    </section>
  ))
}

function ThreadRow({ thread }: { thread: Thread }) {
  const project = useThreads((state) => projectOf(state.projects, thread.project))
  const current = useThreads((state) => !state.composing && state.current === thread.id)
  const unseen = useThreads((state) => thread.updatedAt > (state.seen[thread.id] ?? 0))
  const attention = thread.state === 'needsYou' || thread.state === 'failed'

  return (
    <button
      type="button"
      aria-current={current ? 'page' : undefined}
      onClick={() => openThread(thread.id)}
      className={cn(
        'grid w-full grid-cols-[18px_1fr_auto] items-start gap-x-2 rounded-md px-2 py-1.75 text-left text-foreground outline-none hover:bg-hover focus-visible:ring-1 focus-visible:ring-ring',
        current && 'bg-selected hover:bg-selected',
      )}
    >
      {project ? <ProjectTile project={project} /> : <span />}
      <span className="truncate leading-4.5">{thread.title}</span>
      <span className="flex self-center">
        {attention && <span className="size-1.75 rounded-full bg-attention" />}
        {thread.state === 'running' && (
          <Icon icon={Loading03Icon} className="animate-spin text-subtle-foreground" />
        )}
        {thread.state === 'idle' && unseen && !current && (
          <span
            aria-label="New since you looked"
            className="size-1.75 rounded-full bg-foreground"
          />
        )}
      </span>
      <span
        className={cn(
          'col-start-2 col-end-4 mt-px truncate text-[12px] leading-4',
          attention ? 'text-attention' : 'text-muted-foreground',
        )}
      >
        {status(thread)}
      </span>
    </button>
  )
}

function status(thread: Thread): string {
  switch (thread.state) {
    case 'needsYou':
      return 'Waiting for you'
    case 'failed':
      return 'Stopped with an error'
    case 'running':
      return 'Working'
    case 'idle':
      return `Finished · ${ago(thread.updatedAt, Date.now())}`
  }
}
