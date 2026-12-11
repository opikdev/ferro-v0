import { create } from 'zustand'

import type { DraftKey } from './drafts'

/**
 * A composer asked to take the focus, such as after code was added to its message from a Files
 * card. It may not be on screen yet, so the request waits until that composer shows.
 */
export const useComposerFocus = create<{ wanted: DraftKey | null }>()(() => ({ wanted: null }))

export function focusComposer(draft: DraftKey): void {
  useComposerFocus.setState({ wanted: draft })
}

/** Takes the request if it is for `draft`, so only one composer answers it. */
export function takeFocusRequest(draft: DraftKey): boolean {
  if (useComposerFocus.getState().wanted !== draft) return false
  useComposerFocus.setState({ wanted: null })
  return true
}
