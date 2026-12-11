/** How well a label matches; lower is better. */
export type Tier = 0 | 1 | 2 | 3 | 4

const EXACT: Tier = 0
const START: Tier = 1
const WORD_START: Tier = 2
const ANYWHERE: Tier = 3
const IN_ORDER: Tier = 4

/** Shorter queries match only as typed, so a letter or two doesn't match half the list. */
const FUZZY_FROM = 3
/** In an in-order match, a letter counts this close after the one before, or at a word's start. */
const FUZZY_GAP = 3

const WORD_BREAK = /[\s\-_/.(]/

/** How a label matches, and which of its characters did, for highlighting. */
export interface Match {
  tier: Tier
  positions: number[]
}

/**
 * Plain tiers, so the order stays predictable: the whole label, its start, a word's start,
 * anywhere, then (for 3 or more characters) the query's letters in order.
 */
export function match(query: string, label: string): Match | null {
  const needle = query.trim().toLowerCase()
  if (needle === '') return { tier: EXACT, positions: [] }
  const haystack = label.toLowerCase()
  const at = haystack.indexOf(needle)
  if (at !== -1) {
    const positions = (from: number) => span(from, needle.length)
    if (at === 0) return { tier: haystack === needle ? EXACT : START, positions: positions(0) }
    for (let from = at; from !== -1; from = haystack.indexOf(needle, from + 1)) {
      if (WORD_BREAK.test(haystack[from - 1] ?? '')) {
        return { tier: WORD_START, positions: positions(from) }
      }
    }
    return { tier: ANYWHERE, positions: positions(at) }
  }
  const letters = needle.replaceAll(/\s+/g, '')
  if (letters.length < FUZZY_FROM) return null
  const positions = inOrder(haystack, letters)
  return positions ? { tier: IN_ORDER, positions } : null
}

/** `match` for callers that need only the tier. */
export function rank(query: string, label: string): Tier | null {
  return match(query, label)?.tier ?? null
}

/** How far apart an in-order match's letters are; tighter ranks higher. */
export function spread(found: Match): number {
  return found.tier === IN_ORDER ? width(found.positions) : 0
}

/** The items that match, best first; ties keep the order they came in. */
export function ranked<T>(query: string, items: readonly T[], label: (item: T) => string): T[] {
  return items
    .map((item, index) => ({ item, index, found: match(query, label(item)) }))
    .filter((each): each is { item: T; index: number; found: Match } => each.found !== null)
    .toSorted(
      (a, b) =>
        a.found.tier - b.found.tier || spread(a.found) - spread(b.found) || a.index - b.index,
    )
    .map((each) => each.item)
}

function span(start: number, length: number): number[] {
  return Array.from({ length }, (_, index) => start + index)
}

/**
 * Where the letters fall in the tightest run that holds them in order, each close to the one
 * before or starting a word, or `null` when none reads as what the user meant.
 */
function inOrder(haystack: string, letters: string): number[] | null {
  let best: number[] | null = null
  for (let start = haystack.indexOf(letters.charAt(0)); start !== -1;) {
    const positions = [start]
    for (const letter of letters.slice(1)) {
      const at = nextFit(haystack, letter, positions.at(-1) ?? start)
      if (at === -1) break
      positions.push(at)
    }
    if (positions.length === letters.length && (!best || width(positions) < width(best))) {
      best = positions
    }
    start = haystack.indexOf(letters.charAt(0), start + 1)
  }
  return best
}

/** The next `letter` after `previous` that sits close to it or starts a word, or -1. */
function nextFit(haystack: string, letter: string, previous: number): number {
  for (let at = haystack.indexOf(letter, previous + 1); at !== -1;) {
    if (at - previous <= FUZZY_GAP || WORD_BREAK.test(haystack[at - 1] ?? '')) return at
    at = haystack.indexOf(letter, at + 1)
  }
  return -1
}

function width(positions: readonly number[]): number {
  return (positions.at(-1) ?? 0) - (positions[0] ?? 0)
}
