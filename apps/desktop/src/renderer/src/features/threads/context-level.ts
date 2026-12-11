import type { ContextUsage } from '@ferro/protocol'

/** Below this a nearly empty context is nothing to act on, so the ring stays away. */
const SHOWN_FROM = 0.5
const FILLING_FROM = 0.8
const FULL_FROM = 0.95

export type ContextLevel = 'calm' | 'filling' | 'full'

export function contextLevel({ used, window }: ContextUsage): ContextLevel | null {
  if (window <= 0) return null
  const ratio = used / window
  if (ratio < SHOWN_FROM) return null
  if (ratio < FILLING_FROM) return 'calm'
  return ratio < FULL_FROM ? 'filling' : 'full'
}

/** A token count the way people say it: 840, 12k, 1.2M. */
export function tokens(count: number): string {
  if (count < 1000) return String(count)
  if (count < 1_000_000) return `${Math.round(count / 1000)}k`
  return `${Number((count / 1_000_000).toFixed(1))}M`
}
