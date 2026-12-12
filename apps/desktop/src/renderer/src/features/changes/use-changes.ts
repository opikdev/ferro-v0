import type { BranchCommit, ChangeScope, FileChange, ThreadId, TurnId } from '@ferro/protocol'

import { type Fetched, useFetched } from '@/features/daemon/use-fetched'

import type { ChangesPlace } from './selection'

/** A thread's diff for the place a Changes card shows, fetched again as `version` moves. */
export function useChanges(
  thread: ThreadId,
  place: ChangesPlace,
  turn: TurnId | undefined,
  version: number,
  ignoreWhitespace: boolean,
): Fetched<FileChange[]> {
  const scope = toScope(place, turn)
  return useFetched(
    scope && `${thread}/${scopeKey(scope)}/${ignoreWhitespace ? 'w' : ''}`,
    () =>
      window.ferro.request('changes.get', {
        thread,
        scope: scope ?? { type: 'branch' },
        ignoreWhitespace,
      }),
    version,
  )
}

/** The commits on the thread's branch, newest first; fetched only when `wanted`. */
export function useCommits(
  thread: ThreadId,
  wanted: boolean,
  version: number,
): Fetched<BranchCommit[]> {
  return useFetched(
    wanted ? `${thread}/commits` : null,
    () => window.ferro.request('changes.commits', { thread }),
    version,
  )
}

/** What to ask the daemon for; the turn scope needs a turn, which a new thread doesn't have. */
export function toScope(place: ChangesPlace, turn: TurnId | undefined): ChangeScope | null {
  switch (place.scope) {
    case 'turn':
      return turn === undefined ? null : { type: 'turn', turn }
    case 'uncommitted':
      return { type: 'uncommitted' }
    case 'branch':
      return { type: 'branch' }
    case 'commits':
      return place.commits && { type: 'commits', ...place.commits }
  }
}

/** Names a scope, so marks and fetches made in one view of the changes stay in it. */
export function scopeKey(scope: ChangeScope): string {
  switch (scope.type) {
    case 'turn':
      return `turn:${scope.turn}`
    case 'commits':
      return `commits:${scope.first}..${scope.last}`
    case 'uncommitted':
    case 'branch':
      return scope.type
  }
}
