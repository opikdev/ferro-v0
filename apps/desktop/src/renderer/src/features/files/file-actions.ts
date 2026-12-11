import type { Thread, ThreadId } from '@ferro/protocol'

import { addComment } from '@/features/changes/comments'
import { useLayout } from '@/features/layout/store'
import { focusComposer } from '@/features/threads/composer-focus'
import { draftOf, setDraft, threadDraft } from '@/features/threads/drafts'

import type { Lines } from './store'

/** A worktree path as the full path macOS knows it by. */
export function fullPath(thread: Thread, path: string): string {
  const root = thread.worktree.path.replace(/\/$/, '')
  return path === '' ? root : `${root}/${path}`
}

/** Puts `@path` in the thread's message, as typing it would, and takes the user there. */
export function addToMessage(thread: ThreadId, path: string): void {
  const draft = threadDraft(thread)
  const text = draftOf(draft)
  const gap = text === '' || /\s$/.test(text) ? '' : ' '
  setDraft(draft, `${text}${gap}@${path} `)
  toComposer(thread)
}

/** Adds the picked lines to the thread's next message, and takes the user there to ask. */
export function askAbout(thread: ThreadId, path: string, lines: Lines, code: string): void {
  addComment(thread, {
    path,
    line: lines.start,
    ...(lines.end !== lines.start && { endLine: lines.end }),
    side: 'new',
    code,
    text: '',
  })
  toComposer(thread)
}

function toComposer(thread: ThreadId): void {
  useLayout.getState().openThread(thread)
  focusComposer(threadDraft(thread))
}
