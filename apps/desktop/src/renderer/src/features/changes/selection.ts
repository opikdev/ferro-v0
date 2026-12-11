import type { ThreadId } from '@ferro/protocol'
import { create } from 'zustand'

import { useLayout } from '@/features/layout/store'

import type { ScopeName } from './use-changes'

/** What a thread's Changes card shows: which changes, and which file of them. */
export interface ChangesPlace {
  scope: ScopeName
  chosen: string | null
}

const START: ChangesPlace = { scope: 'turn', chosen: null }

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
  setChangesPlace(thread, { scope: 'uncommitted', chosen: path })
  useLayout.getState().show('changes')
}
