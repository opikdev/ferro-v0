import type { Thread } from '@ferro/protocol'
import { useEffect, useState } from 'react'

import { piecesOf } from '@/features/tasks/progress'
import { approveGoal, useTasks } from '@/features/tasks/store'
import { isUnread, stopGoal } from '@/features/threads/manage'
import { useInPlainFolder, useThreads } from '@/features/threads/store'

import { EDITORS } from '../../../../shared/api'
import { askDelete, archive, setUnread, startRename, stop, toggleGoal, togglePin } from './act'
import { useEditors } from './editors'
import { MENU_PARTS, type MenuKind } from './menu-parts'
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
  menu = 'dropdown',
}: {
  thread: Thread
  group: Group
  onDone: () => void
  /** Where the rename happens; the sidebar row by default. */
  onRename?: (() => void) | undefined
  /** The kind of menu it is drawn in. */
  menu?: MenuKind
}) {
  const { Item, Separator, Shortcut } = MENU_PARTS[menu]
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
      <Item onClick={onRename ?? (() => startRename(thread.id))}>
        Rename
        <Shortcut>F2</Shortcut>
      </Item>
      <Item onClick={() => togglePin([thread])}>
        {thread.pinnedAt === null ? 'Pin' : 'Unpin'}
        <Shortcut>P</Shortcut>
      </Item>
      {group === 'done' && (
        <Item onClick={() => setUnread([thread.id], !unread)}>
          {unread ? 'Mark as read' : 'Mark as unread'}
          <Shortcut>U</Shortcut>
        </Item>
      )}
      {goal && (
        <Item onClick={() => toggleGoal(thread.id, group)}>
          Show or hide tasks
          <Shortcut>←→</Shortcut>
        </Item>
      )}
      {(ownCheckout || pr) && <Separator />}
      {ownCheckout && (
        <>
          {!plain && (
            <Item closeOnClick={false} onClick={() => copy('branch', thread.worktree.branch)}>
              {copied === 'branch' ? 'Copied' : 'Copy branch name'}
            </Item>
          )}
          <Item closeOnClick={false} onClick={() => copy('path', thread.worktree.path)}>
            {copied === 'path' ? 'Copied' : plain ? 'Copy folder path' : 'Copy worktree path'}
          </Item>
          <Item onClick={() => void window.ferro.revealPath(thread.worktree.path)}>
            Reveal in Finder
          </Item>
          {editors.map((editor) => (
            <Item
              key={editor}
              onClick={() => void window.ferro.openInEditor(editor, thread.worktree.path)}
            >
              Open in {EDITORS[editor].name}
            </Item>
          ))}
        </>
      )}
      {pr && <Item onClick={() => window.open(pr.url)}>Open pull request</Item>}
      <Separator />
      {drafts && <Item onClick={() => approveGoal(thread.id)}>Approve all drafts</Item>}
      {thread.state === 'running' && (
        <Item onClick={() => stop([thread.id])}>
          Stop
          <Shortcut>⌘.</Shortcut>
        </Item>
      )}
      {tasksRunning && <Item onClick={() => stopGoal(thread.id)}>Stop all tasks</Item>}
      {group === 'done' && (
        <Item onClick={() => void archive([thread.id])}>
          Archive
          <Shortcut>E</Shortcut>
        </Item>
      )}
      <Item variant="destructive" onClick={() => askDelete([thread.id])}>
        Delete…
        <Shortcut>⌘⌫</Shortcut>
      </Item>
    </>
  )
}
