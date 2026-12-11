/** A path that matches a query, with the matched characters' indices for highlighting. */
export interface Match {
  path: string
  /** Lower is better. */
  score: number
  positions: number[]
}

/** How much worse each kind of match ranks than the one before. */
const TIER = 1_000_000

/**
 * Whether `path` matches `query`, and how well: the name holding the query beats the path holding
 * it, which beats the query's characters appearing in order. Case is ignored.
 */
export function matchPath(path: string, query: string): Match | null {
  const wanted = query.toLowerCase().replaceAll(/\s+/g, '')
  if (wanted === '') return null
  const lower = path.toLowerCase()
  const nameAt = lower.lastIndexOf('/') + 1
  const inName = lower.indexOf(wanted, nameAt)
  if (inName !== -1) {
    const tier = lower.length - nameAt === wanted.length ? 0 : inName === nameAt ? 1 : 2
    return { path, score: tier * TIER + path.length, positions: span(inName, wanted.length) }
  }
  const inPath = lower.indexOf(wanted)
  if (inPath !== -1) {
    return {
      path,
      score: 3 * TIER + inPath * 100 + path.length,
      positions: span(inPath, wanted.length),
    }
  }
  const positions = inOrder(lower, wanted)
  if (!positions) return null
  const first = positions[0] ?? 0
  const spread = (positions.at(-1) ?? 0) - first
  return { path, score: 4 * TIER + spread * 100 + path.length, positions }
}

/** The best matches first; ties go to the shorter path, then by name. */
export function rankPaths(paths: readonly string[], query: string): Match[] {
  const matches: Match[] = []
  for (const path of paths) {
    const match = matchPath(path, query)
    if (match) matches.push(match)
  }
  return matches.toSorted((a, b) => a.score - b.score || a.path.localeCompare(b.path))
}

function span(start: number, length: number): number[] {
  return Array.from({ length }, (_, index) => start + index)
}

/**
 * Where each character of `query` falls in `path`, in order, or `null` if they don't all. Matching
 * from the end keeps the characters in the file's name where it can, since that's what people type.
 */
function inOrder(path: string, query: string): number[] | null {
  const positions: number[] = []
  let at = path.length
  for (let index = query.length - 1; index >= 0; index--) {
    if (at === 0) return null
    at = path.lastIndexOf(query[index] ?? '', at - 1)
    if (at === -1) return null
    positions.unshift(at)
  }
  return positions
}
