import type { ThreadId } from '@ferro/protocol'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

/** Where a draft belongs: a thread's reply box, or the one new-thread box. */
export type DraftKey = `thread:${string}` | 'new'

interface Draft {
  text: string
  updatedAt: number
}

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

/** Whether the thread has text waiting to be sent. */
export function useHasDraft(thread: ThreadId): boolean {
  return useDrafts((state) => (state.drafts[threadDraft(thread)]?.text.trim() ?? '') !== '')
}

export function draftOf(key: DraftKey): string {
  return useDrafts.getState().drafts[key]?.text ?? ''
}

/** Keeps `text` as the draft; an empty one is dropped. */
export function setDraft(key: DraftKey, text: string): void {
  useDrafts.setState((state) => {
    const { [key]: _, ...rest } = state.drafts
    return { drafts: text === '' ? rest : { ...rest, [key]: { text, updatedAt: Date.now() } } }
  })
}

export function dropThreadDraft(thread: ThreadId): void {
  setDraft(threadDraft(thread), '')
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
