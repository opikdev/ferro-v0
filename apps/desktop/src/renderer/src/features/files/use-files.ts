import type { FileContent, ThreadId, WorktreeFile } from '@ferro/protocol'

import { type Fetched, useFetched } from '@/features/daemon/use-fetched'

/** The thread's worktree files, fetched again as `version` moves. */
export function useFileList(thread: ThreadId, version: number): Fetched<WorktreeFile[]> {
  return useFetched(thread, () => window.ferro.request('files.list', { thread }), version)
}

/** One file of the worktree; `null` reads nothing. */
export function useFile(
  thread: ThreadId,
  path: string | null,
  version: number,
): Fetched<FileContent> {
  return useFetched(
    path && `${thread}/${path}`,
    () => window.ferro.request('files.read', { thread, path: path ?? '' }),
    version,
  )
}
