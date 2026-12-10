const SECOND_MS = 1000
const MINUTE_MS = 60 * SECOND_MS
const HOUR_MS = 60 * MINUTE_MS
/** Below this a duration keeps a tenth of a second: "4.2s". */
const TENTHS_BELOW_MS = 10 * SECOND_MS
const MICROS_PER_DOLLAR = 1_000_000

/** How long something took, as briefly as a step needs: "4.2s", "42s", "2m 14s", "1h 5m". */
export function duration(ms: number): string {
  const safe = Math.max(0, ms)
  if (safe < TENTHS_BELOW_MS) return `${(Math.floor(safe / 100) / 10).toFixed(1)}s`
  if (safe < MINUTE_MS) return `${Math.floor(safe / SECOND_MS)}s`
  if (safe < HOUR_MS) {
    const rest = Math.floor((safe % MINUTE_MS) / SECOND_MS)
    return `${Math.floor(safe / MINUTE_MS)}m${rest > 0 ? ` ${rest}s` : ''}`
  }
  const minutes = Math.floor((safe % HOUR_MS) / MINUTE_MS)
  return `${Math.floor(safe / HOUR_MS)}h${minutes > 0 ? ` ${minutes}m` : ''}`
}

/** Whole seconds, for "Thought for 4s", where tenths would be noise. */
export function seconds(ms: number): string {
  return ms < MINUTE_MS ? `${Math.max(1, Math.round(ms / SECOND_MS))}s` : duration(ms)
}

/** A running clock: "0:07", "12:40". */
export function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / SECOND_MS))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

/** What a turn cost: "$0.04", or "<$0.01" for less than a cent. */
export function cost(micros: number): string {
  const dollars = micros / MICROS_PER_DOLLAR
  return dollars > 0 && dollars < 0.01 ? '<$0.01' : `$${dollars.toFixed(2)}`
}
