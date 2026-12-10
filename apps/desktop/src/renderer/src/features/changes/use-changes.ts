import type { ChangeScope, FileChange, ThreadId, TurnId } from '@ferro/protocol'

import { type Fetched, useFetched } from '@/features/daemon/use-fetched'

export type ScopeName = ChangeScope['type']

/** A thread's diff for `scope`, fetched again as `version` moves. The turn scope needs `turn`. */
export function useChanges(
  thread: ThreadId,
  scope: ScopeName,
  turn: TurnId | undefined,
  version: number,
): Fetched<FileChange[]> {
  const request = toScope(scope, turn)
  return useFetched(
    request && `${thread}/${scope}/${turn ?? ''}`,
    () => window.ferro.request('changes.get', { thread, scope: request ?? { type: 'branch' } }),
    version,
  )
}

function toScope(scope: ScopeName, turn: TurnId | undefined): ChangeScope | null {
  switch (scope) {
    case 'turn':
      return turn === undefined ? null : { type: 'turn', turn }
    case 'uncommitted':
      return { type: 'uncommitted' }
    case 'branch':
      return { type: 'branch' }
  }
}

/** Identifies a file's diff, so a review mark can tell when the file changed again. */
export function fingerprint(file: FileChange): string {
  let hash = FNV_OFFSET
  for (const hunk of file.hunks) {
    for (const line of hunk.lines) {
      const text = `${line.kind}${line.text}\n`
      for (let index = 0; index < text.length; index += 1) {
        hash = Math.imul(hash ^ text.charCodeAt(index), FNV_PRIME) >>> 0
      }
    }
  }
  return `${file.added}-${file.removed}-${hash.toString(36)}`
}

const FNV_OFFSET = 0x811c9dc5
const FNV_PRIME = 0x01000193
