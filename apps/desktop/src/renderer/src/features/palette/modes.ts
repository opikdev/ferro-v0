/** What a search covers, picked by a prefix typed at its start. */
export type Mode = 'all' | 'threads' | 'files' | 'agents' | 'actions'

/** The modes a prefix picks, in the order the chip row shows them. */
export const PREFIXES: readonly { mode: Exclude<Mode, 'all'>; prefix: string; chip: string }[] = [
  { mode: 'threads', prefix: '@thread ', chip: '@thread' },
  { mode: 'files', prefix: '@file ', chip: '@file' },
  { mode: 'agents', prefix: '@agent ', chip: '@agent' },
  { mode: 'actions', prefix: '>', chip: '> action' },
]

/** The mode `query` asks for and the words after its prefix. */
export function modeOf(query: string): { mode: Mode; prefix: string; words: string } {
  const found = PREFIXES.find(({ prefix }) => query.startsWith(prefix))
  return found
    ? { mode: found.mode, prefix: found.prefix, words: query.slice(found.prefix.length) }
    : { mode: 'all', prefix: '', words: query }
}

/** The prefix a partly typed one such as `@f` stands for, for Tab to finish. */
export function completion(query: string): string | null {
  if (!query.startsWith('@') || query.includes(' ')) return null
  return PREFIXES.find(({ prefix }) => prefix.startsWith(query) && prefix !== query)?.prefix ?? null
}
