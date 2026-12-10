import type { ThreadId } from '@ferro/protocol'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

/** A note on one line of a diff, waiting to go to the agent with the next message. */
export interface LineComment {
  id: string
  path: string
  /** The line's number on the side it was left on. */
  line: number
  side: 'old' | 'new'
  /** The line as it read, so the agent can find it after the file moves on. */
  code: string
  text: string
}

interface CommentsState {
  comments: Partial<Record<ThreadId, LineComment[]>>
  /** For each thread, the files marked reviewed in each view and what their diff was then. */
  reviewed: Partial<Record<ThreadId, Record<string, string>>>
}

const STORAGE_KEY = 'ferro.review'
const NO_COMMENTS: LineComment[] = []

export const useReview = create<CommentsState>()(
  persist((): CommentsState => ({ comments: {}, reviewed: {} }), { name: STORAGE_KEY }),
)

export function useComments(thread: ThreadId): LineComment[] {
  return useReview((state) => state.comments[thread] ?? NO_COMMENTS)
}

export function addComment(thread: ThreadId, comment: Omit<LineComment, 'id'>): void {
  useReview.setState((state) => ({
    comments: {
      ...state.comments,
      [thread]: [...(state.comments[thread] ?? []), { ...comment, id: crypto.randomUUID() }],
    },
  }))
}

export function removeComment(thread: ThreadId, id: string): void {
  useReview.setState((state) => ({
    comments: {
      ...state.comments,
      [thread]: (state.comments[thread] ?? []).filter((comment) => comment.id !== id),
    },
  }))
}

export function clearComments(thread: ThreadId): void {
  useReview.setState((state) => ({ comments: { ...state.comments, [thread]: [] } }))
}

export function setReviewed(thread: ThreadId, key: string, fingerprint: string | null): void {
  useReview.setState((state) => {
    const files = { ...state.reviewed[thread] }
    if (fingerprint === null) delete files[key]
    else files[key] = fingerprint
    return { reviewed: { ...state.reviewed, [thread]: files } }
  })
}

/** The message that carries review comments to the agent, after whatever the user wrote. */
export function withComments(prompt: string, comments: readonly LineComment[]): string {
  if (comments.length === 0) return prompt
  const notes = comments
    .map(
      (comment) =>
        `${comment.path}:${comment.line}${comment.side === 'old' ? ' (removed line)' : ''}\n` +
        `> ${comment.code.trim()}\n${comment.text.trim()}`,
    )
    .join('\n\n')
  const intro = prompt.trim() === '' ? 'Please address my review comments:' : 'Review comments:'
  return [prompt.trim(), `${intro}\n\n${notes}`].filter(Boolean).join('\n\n')
}
