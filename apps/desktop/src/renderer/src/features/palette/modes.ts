/** What a search covers, picked by a prefix typed at its start. */
export type Mode = 'all' | 'threads' | 'files' | 'agents' | 'actions'

/** The modes a prefix picks, in the order the chip row shows them. */
export const PREFIXES: readonly {
  mode: Exclude<Mode, 'all'>
  prefix: string
  chip: string
  /** What the prefix searches, for the help the palette shows on `?`. */
  about: string
}[] = [
  { mode: 'threads', prefix: '@thread ', chip: '@thread', about: 'Threads, by title' },
  { mode: 'files', prefix: '@file ', chip: '@file', about: "Files in the open thread's worktree" },
  { mode: 'agents', prefix: '@agent ', chip: '@agent', about: 'Start a new thread with an agent' },
  { mode: 'actions', prefix: '>', chip: '> action', about: 'Actions and their keys' },
]

/** Typed first, it shows what the palette can do instead of searching. */
export const HELP_PREFIX = '?'

export function isHelp(query: string): boolean {
  return query.trimStart().startsWith(HELP_PREFIX)
}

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
