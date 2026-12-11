import type { ThreadId } from '@ferro/protocol'
import { create } from 'zustand'

import { useLayout } from '@/features/layout/store'

/** Which changes a card shows: one turn's, what isn't committed, the branch's or some commits'. */
export type ScopeName = 'turn' | 'uncommitted' | 'branch' | 'commits'

/** The commits picked, oldest and newest; one commit when they are the same. */
export interface CommitRange {
  first: string
  last: string
}

/** What a thread's Changes card shows: which changes, and the file to bring into view. */
export interface ChangesPlace {
  scope: ScopeName
  commits: CommitRange | null
  /** A file to scroll to; it clears once shown. */
  reveal: string | null
}

const START: ChangesPlace = { scope: 'turn', commits: null, reveal: null }

export const useChangesPlaces = create<{ places: Partial<Record<ThreadId, ChangesPlace>> }>()(
  () => ({ places: {} }),
)

export function useChangesPlace(thread: ThreadId): ChangesPlace {
  return useChangesPlaces((state) => state.places[thread] ?? START)
}

export function setChangesPlace(thread: ThreadId, change: Partial<ChangesPlace>): void {
  useChangesPlaces.setState(({ places }) => ({
    places: { ...places, [thread]: { ...(places[thread] ?? START), ...change } },
  }))
}

/** Shows `path`'s uncommitted diff in a Changes card, bringing one on screen beside the thread. */
export function showChange(thread: ThreadId, path: string): void {
  setChangesPlace(thread, { scope: 'uncommitted', commits: null, reveal: path })
  useLayout.getState().show('changes')
}
