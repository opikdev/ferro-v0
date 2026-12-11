import type { Thread } from '@ferro/protocol'
import { useEffect, useState } from 'react'

import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
} from '@/components/ui/dropdown-menu'
import { piecesOf } from '@/features/tasks/progress'
import { approveGoal, useTasks } from '@/features/tasks/store'
import { isUnread, stopGoal } from '@/features/threads/manage'
import { useInPlainFolder, useThreads } from '@/features/threads/store'

import { EDITORS } from '../../../../shared/api'
import { askDelete, archive, setUnread, startRename, stop, toggleGoal, togglePin } from './act'
import { useEditors } from './editors'
import type { Group } from './order'

/** How long a copy item says "Copied" before the menu closes. */
const COPIED_MS = 700

type Copyable = 'branch' | 'path'

/**
 * What a thread offers, the same from right-click and from its `⋯` button. Copying says so in
 * the item itself, then `onDone` closes the menu.
 */
export function ThreadMenuItems({
  thread,
  group,
  onDone,
  onRename,
}: {
  thread: Thread
  group: Group
  onDone: () => void
  /** Where the rename happens; the sidebar row by default. */
  onRename?: (() => void) | undefined
}) {
  const editors = useEditors()
  const [copied, setCopied] = useState<Copyable | null>(null)
  useEffect(() => {
    if (copied === null) return
    const timer = setTimeout(onDone, COPIED_MS)
    return () => clearTimeout(timer)
  }, [copied, onDone])
  const copy = (what: Copyable, text: string) => {
    void window.ferro.copyText(text).then(() => setCopied(what))
  }
  const unread = useThreads((state) => isUnread(thread, state.seen))
  const tasks = useTasks((state) => state.tasks)
  const goal = thread.kind === 'goal'
  const tasksRunning = useThreads((state) =>
    state.threads.some((each) => each.goal === thread.id && each.state === 'running'),
  )
  // A goal reads the project's own checkout, and a merged thread's worktree is gone.
  const ownCheckout = !goal && thread.line?.stage !== 'done'
  const plain = useInPlainFolder(thread)
  const pr = thread.line?.pr
  const drafts = goal && piecesOf(thread, tasks, []).some((piece) => piece.task.status === 'triage')

  return (
    <>
      <DropdownMenuItem onClick={onRename ?? (() => startRename(thread.id))}>
        Rename
        <DropdownMenuShortcut>F2</DropdownMenuShortcut>
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => togglePin([thread])}>
        {thread.pinnedAt === null ? 'Pin' : 'Unpin'}
        <DropdownMenuShortcut>P</DropdownMenuShortcut>
      </DropdownMenuItem>
      {group === 'done' && (
        <DropdownMenuItem onClick={() => setUnread([thread.id], !unread)}>
          {unread ? 'Mark as read' : 'Mark as unread'}
          <DropdownMenuShortcut>U</DropdownMenuShortcut>
        </DropdownMenuItem>
      )}
      {goal && (
        <DropdownMenuItem onClick={() => toggleGoal(thread.id, group)}>
          Show or hide tasks
          <DropdownMenuShortcut>←→</DropdownMenuShortcut>
        </DropdownMenuItem>
      )}
      {(ownCheckout || pr) && <DropdownMenuSeparator />}
      {ownCheckout && (
        <>
          {!plain && (
            <DropdownMenuItem
              closeOnClick={false}
              onClick={() => copy('branch', thread.worktree.branch)}
            >
              {copied === 'branch' ? 'Copied' : 'Copy branch name'}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem closeOnClick={false} onClick={() => copy('path', thread.worktree.path)}>
            {copied === 'path' ? 'Copied' : plain ? 'Copy folder path' : 'Copy worktree path'}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => void window.ferro.revealPath(thread.worktree.path)}>
            Reveal in Finder
          </DropdownMenuItem>
          {editors.map((editor) => (
            <DropdownMenuItem
              key={editor}
              onClick={() => void window.ferro.openInEditor(editor, thread.worktree.path)}
            >
              Open in {EDITORS[editor].name}
            </DropdownMenuItem>
          ))}
        </>
      )}
      {pr && (
        <DropdownMenuItem onClick={() => window.open(pr.url)}>Open pull request</DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      {drafts && (
        <DropdownMenuItem onClick={() => approveGoal(thread.id)}>
          Approve all drafts
        </DropdownMenuItem>
      )}
      {thread.state === 'running' && (
        <DropdownMenuItem onClick={() => stop([thread.id])}>
          Stop
          <DropdownMenuShortcut>⌘.</DropdownMenuShortcut>
        </DropdownMenuItem>
      )}
      {tasksRunning && (
        <DropdownMenuItem onClick={() => stopGoal(thread.id)}>Stop all tasks</DropdownMenuItem>
      )}
      {group === 'done' && (
        <DropdownMenuItem onClick={() => void archive([thread.id])}>
          Archive
          <DropdownMenuShortcut>E</DropdownMenuShortcut>
        </DropdownMenuItem>
      )}
      <DropdownMenuItem variant="destructive" onClick={() => askDelete([thread.id])}>
        Delete…
        <DropdownMenuShortcut>⌘⌫</DropdownMenuShortcut>
      </DropdownMenuItem>
    </>
  )
}
