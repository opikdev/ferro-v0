import type { ThreadId } from '@ferro/protocol'
import { create } from 'zustand'

/** A thread whose header should start renaming it, asked from outside the header. */
export const useRenameRequest = create<{ thread: ThreadId | null }>()(() => ({ thread: null }))

export function askRename(thread: ThreadId): void {
  useRenameRequest.setState({ thread })
}

export function takeRenameRequest(): void {
  useRenameRequest.setState({ thread: null })
}
