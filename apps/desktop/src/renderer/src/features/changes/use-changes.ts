import type { ChangeScope, FileChange, ThreadId, TurnId } from '@ferro/protocol'
import { useEffect, useState } from 'react'

const REFETCH_DELAY_MS = 300

export type ScopeName = ChangeScope['type']

export type ChangesState =
  | { state: 'loading' }
  | { state: 'ready'; files: FileChange[] }
  | { state: 'failed'; message: string }

/**
 * A thread's diff for `scope`, fetched again whenever `version` moves. The last diff stays up
 * while the next one loads, so the view doesn't flicker as the agent works. The turn scope needs
 * `turn`.
 */
export function useChanges(
  thread: ThreadId,
  scope: ScopeName,
  turn: TurnId | undefined,
  version: number,
): ChangesState {
  const key = scope === 'turn' && turn === undefined ? null : `${thread}/${scope}/${turn ?? ''}`
  const [result, setResult] = useState<{ key: string | null; changes: ChangesState }>({
    key: null,
    changes: { state: 'loading' },
  })

  useEffect(() => {
    const request = toScope(scope, turn)
    if (!request || key === null) return
    let current = true
    const load = async () => {
      let changes: ChangesState
      try {
        const files = await window.ferro.request('changes.get', { thread, scope: request })
        changes = { state: 'ready', files }
      } catch (error) {
        changes = {
          state: 'failed',
          message: error instanceof Error ? error.message : String(error),
        }
      }
      if (current) setResult({ key, changes })
    }
    // Waiting first gathers a burst of edits, which each move `version`, into one fetch.
    const timer = setTimeout(() => void load(), version === 0 ? 0 : REFETCH_DELAY_MS)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [thread, scope, turn, key, version])

  return result.key === key ? result.changes : { state: 'loading' }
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
