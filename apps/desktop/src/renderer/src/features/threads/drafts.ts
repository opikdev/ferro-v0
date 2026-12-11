import type { Attachment, ThreadId } from '@ferro/protocol'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

/** Where a draft belongs: a thread's reply box, or the one new-thread box. */
export type DraftKey = `thread:${string}` | 'new'

interface Draft {
  text: string
  /** Files kept by ferrod for this message; older drafts have none. */
  attachments?: Attachment[]
  updatedAt: number
}

const NO_ATTACHMENTS: readonly Attachment[] = []

interface DraftsState {
  drafts: Partial<Record<DraftKey, Draft>>
  /** First prompts sent from the new-thread box, newest first, for ↑ there. */
  firstPrompts: string[]
}

const STORAGE_KEY = 'ferro.drafts'
/** A draft nobody touched for this long is let go. */
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000
const FIRST_PROMPTS_KEPT = 20

export const useDrafts = create<DraftsState>()(
  persist((): DraftsState => ({ drafts: {}, firstPrompts: [] }), {
    name: STORAGE_KEY,
    onRehydrateStorage: () => (state) => {
      if (state) useDrafts.setState({ drafts: fresh(state.drafts, Date.now()) })
    },
  }),
)

export function fresh(drafts: DraftsState['drafts'], now: number): DraftsState['drafts'] {
  return Object.fromEntries(
    Object.entries(drafts).filter(([, draft]) => draft && now - draft.updatedAt < MAX_AGE_MS),
  )
}

export const threadDraft = (thread: ThreadId): DraftKey => `thread:${thread}`

export function useDraft(key: DraftKey): string {
  return useDrafts((state) => state.drafts[key]?.text ?? '')
}

export function draftAttachmentsOf(key: DraftKey): readonly Attachment[] {
  return useDrafts.getState().drafts[key]?.attachments ?? NO_ATTACHMENTS
}

export function useDraftAttachments(key: DraftKey): readonly Attachment[] {
  return useDrafts((state) => state.drafts[key]?.attachments ?? NO_ATTACHMENTS)
}

/** Whether the thread has text or files waiting to be sent. */
export function useHasDraft(thread: ThreadId): boolean {
  return useDrafts((state) => {
    const draft = state.drafts[threadDraft(thread)]
    return (draft?.text.trim() ?? '') !== '' || (draft?.attachments?.length ?? 0) > 0
  })
}

export function draftOf(key: DraftKey): string {
  return useDrafts.getState().drafts[key]?.text ?? ''
}

/** Keeps `text` as the draft's words; a draft with no words and no files is dropped. */
export function setDraft(key: DraftKey, text: string): void {
  updateDraft(key, { text })
}

export function setDraftAttachments(key: DraftKey, attachments: readonly Attachment[]): void {
  updateDraft(key, { attachments: [...attachments] })
}

/** Lets the draft go, as once it's sent. */
export function clearDraft(key: DraftKey): void {
  updateDraft(key, { text: '', attachments: [] })
}

export function dropThreadDraft(thread: ThreadId): void {
  clearDraft(threadDraft(thread))
}

function updateDraft(key: DraftKey, change: Partial<Pick<Draft, 'text' | 'attachments'>>): void {
  useDrafts.setState((state) => {
    const { [key]: before, ...rest } = state.drafts
    const text = change.text ?? before?.text ?? ''
    const attachments = change.attachments ?? before?.attachments ?? []
    if (text === '' && attachments.length === 0) return { drafts: rest }
    return { drafts: { ...rest, [key]: { text, attachments, updatedAt: Date.now() } } }
  })
}

export function rememberFirstPrompt(prompt: string): void {
  useDrafts.setState((state) => ({ firstPrompts: recalled([prompt, ...state.firstPrompts]) }))
}

/** Prompts to step back through, newest first: no blanks, no repeats in a row, the newest 20. */
export function recalled(prompts: readonly string[]): string[] {
  const kept: string[] = []
  for (const prompt of prompts) {
    const trimmed = prompt.trim()
    if (trimmed !== '' && kept.at(-1) !== trimmed) kept.push(trimmed)
  }
  return kept.slice(0, FIRST_PROMPTS_KEPT)
}
