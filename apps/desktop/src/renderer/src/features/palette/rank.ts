/** How well a label matches; lower is better, `null` is no match. */
export type Tier = 0 | 1 | 2

const WORD_START = /[\s\-_/.(]/

/**
 * Plain tiers, not fuzzy scores, so the order stays predictable: the label starts with the
 * query, then a word in it does, then the query is anywhere in it.
 */
export function rank(query: string, label: string): Tier | null {
  const needle = query.trim().toLowerCase()
  if (needle === '') return 0
  const haystack = label.toLowerCase()
  const at = haystack.indexOf(needle)
  if (at === -1) return null
  if (at === 0) return 0
  let from = at
  while (from !== -1) {
    if (WORD_START.test(haystack[from - 1] ?? '')) return 1
    from = haystack.indexOf(needle, from + 1)
  }
  return 2
}

/** The items that match, best first; ties keep the order they came in. */
export function ranked<T>(query: string, items: readonly T[], label: (item: T) => string): T[] {
  return items
    .map((item, index) => ({ item, index, tier: rank(query, label(item)) }))
    .filter((each): each is { item: T; index: number; tier: Tier } => each.tier !== null)
    .toSorted((a, b) => a.tier - b.tier || a.index - b.index)
    .map((each) => each.item)
}
