import type { ThreadId } from '@ferro/protocol'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

/**
 * A note on lines of a diff, waiting to go to the agent with the next message. With no text it is
 * a reference: lines picked in a file for the message to be about.
 */
export interface LineComment {
  id: string
  path: string
  /** The line's number on the side it was left on; none for a comment on the whole file. */
  line?: number
  /** The last line of a range; a single line has none. */
  endLine?: number
  side: 'old' | 'new'
  /** The lines as they read, so the agent can find them after the file moves on. */
  code: string
  text: string
}

/** `src/calc.py:5`, `src/calc.py:5-9`, or `src/calc.py` for the whole file. */
export function where(comment: Pick<LineComment, 'path' | 'line' | 'endLine'>): string {
  if (comment.line === undefined) return comment.path
  const end = comment.endLine !== undefined && comment.endLine !== comment.line
  return `${comment.path}:${comment.line}${end ? `-${comment.endLine}` : ''}`
}

export function isFileComment(comment: LineComment): boolean {
  return comment.line === undefined
}

export function isReference(comment: LineComment): boolean {
  return comment.text.trim() === ''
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

export function updateComment(thread: ThreadId, id: string, text: string): void {
  useReview.setState((state) => {
    const comments = [...(state.comments[thread] ?? [])]
    const at = comments.findIndex((comment) => comment.id === id)
    const before = comments[at]
    if (before) comments[at] = { ...before, text }
    return { comments: { ...state.comments, [thread]: comments } }
  })
}

/** Puts a removed comment back where it was in the list. */
export function restoreComment(thread: ThreadId, comment: LineComment, at: number): void {
  useReview.setState((state) => {
    const comments = [...(state.comments[thread] ?? [])]
    comments.splice(Math.min(at, comments.length), 0, comment)
    return { comments: { ...state.comments, [thread]: comments } }
  })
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

/** The message that carries review comments and picked code to the agent, after what the user wrote. */
export function withComments(prompt: string, comments: readonly LineComment[]): string {
  if (comments.length === 0) return prompt
  const notes = comments.filter((comment) => !isReference(comment))
  const references = comments.filter(isReference)
  const intro = prompt.trim() === '' ? 'Please address my review comments:' : 'Review comments:'
  return [
    prompt.trim(),
    notes.length > 0 &&
      `${intro}\n\n${notes
        .map((comment) =>
          isFileComment(comment)
            ? `${where(comment)} (the whole file)\n${comment.text.trim()}`
            : `${where(comment)}${comment.side === 'old' ? ' (removed line)' : ''}\n` +
              `> ${comment.code.trim()}\n${comment.text.trim()}`,
        )
        .join('\n\n')}`,
    references.length > 0 &&
      `The code I mean:\n\n${references
        .map((comment) => `${where(comment)}\n\`\`\`\n${comment.code}\n\`\`\``)
        .join('\n\n')}`,
  ]
    .filter(Boolean)
    .join('\n\n')
}
