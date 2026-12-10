import type { ThreadId } from '@ferro/protocol'
import { create } from 'zustand'

import { useLayout } from '@/features/layout/store'

/** The file each thread's Files card shows, by path from the worktree's root. */
export const useOpenedFiles = create<{ opened: Readonly<Partial<Record<ThreadId, string>>> }>()(
  () => ({ opened: {} }),
)

export function openFile(thread: ThreadId, path: string | null): void {
  useOpenedFiles.setState(({ opened }) => {
    const { [thread]: _previous, ...rest } = opened
    return { opened: path === null ? rest : { ...rest, [thread]: path } }
  })
}

/** Opens `path` in a Files card, bringing one on screen beside the thread if none shows. */
export function revealFile(thread: ThreadId, path: string): void {
  openFile(thread, path)
  useLayout.getState().show('files')
}
