import type { ProjectSuggestion } from '@ferro/protocol'

/** Sessions in the last 30 days that mark a folder as current work. */
const BUSY_SESSIONS = 3
/** More ticked than this is a guess, not a pick. */
const MAX_TICKED = 3

/** The suggestions ticked to begin with: the busiest repositories of the last month, up to three. */
export function preTicked(suggestions: readonly ProjectSuggestion[]): Set<string> {
  return new Set(
    suggestions
      .filter((each) => each.git && each.recent >= BUSY_SESSIONS)
      .slice(0, MAX_TICKED)
      .map((each) => each.path),
  )
}

/** "41 sessions" or "1 session", over the last 90 days. */
export function sessionsLabel(count: number): string {
  return count === 1 ? '1 session' : `${count} sessions`
}
