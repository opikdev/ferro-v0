import { create } from 'zustand'
import { persist } from 'zustand/middleware'

/** How every Changes card shows diffs; the same for all threads. */
export interface ViewPrefs {
  diffStyle: 'unified' | 'split'
  hideTests: boolean
  hideGenerated: boolean
  hideWhitespace: boolean
  /** Marking a file viewed scrolls on to the next one not viewed yet. */
  nextAfterViewed: boolean
}

const STORAGE_KEY = 'ferro.changes'

export const useViewPrefs = create<ViewPrefs>()(
  persist(
    (): ViewPrefs => ({
      diffStyle: 'unified',
      hideTests: false,
      hideGenerated: false,
      hideWhitespace: false,
      nextAfterViewed: true,
    }),
    { name: STORAGE_KEY },
  ),
)

export function setViewPrefs(change: Partial<ViewPrefs>): void {
  useViewPrefs.setState(change)
}
