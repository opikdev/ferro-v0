/** "41 sessions" or "1 session", over the last 90 days. */
export function sessionsLabel(count: number): string {
  return count === 1 ? '1 session' : `${count} sessions`
}
