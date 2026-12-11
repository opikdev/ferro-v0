import type { AgentCommand, WorktreeFile } from '@ferro/protocol'

/** What the user is typing that opens the suggestion menu: `@` names a file, `/` a command. */
export interface Token {
  trigger: '@' | '/'
  query: string
  /** Where the trigger character sits in the text. */
  start: number
}

/** A mention counts only at the start of a word, so `a@b.com` stays text. */
const MENTION = /(?:^|\s)@(\S*)$/
/** A command counts only as the first thing in the message. */
const COMMAND = /^\/(\S*)$/
/** More would only bury the file that's wanted. */
const MAX_FILES = 50

export function activeToken(text: string, caret: number): Token | null {
  const before = text.slice(0, caret)
  const command = COMMAND.exec(before)
  if (command) return { trigger: '/', query: command[1] ?? '', start: 0 }
  const mention = MENTION.exec(before)
  if (!mention) return null
  const query = mention[1] ?? ''
  return { trigger: '@', query, start: caret - query.length - 1 }
}

/** The text with the token replaced by `insert` and a space, and where the caret goes. */
export function complete(text: string, token: Token, caret: number, insert: string) {
  const next = `${text.slice(0, token.start)}${insert} ${text.slice(caret).replace(/^ /, '')}`
  return { text: next, caret: token.start + insert.length + 1 }
}

/**
 * Files for an `@` query: the ones changed in this worktree first, as they're what the
 * conversation is about; then by how well the name matches.
 */
export function rankFiles(files: readonly WorktreeFile[], query: string): WorktreeFile[] {
  const wanted = query.toLowerCase()
  const scored: { file: WorktreeFile; score: number }[] = []
  for (const file of files) {
    const score = matchScore(file.path.toLowerCase(), wanted)
    if (score !== null) scored.push({ file, score })
  }
  return scored
    .toSorted(
      (a, b) =>
        a.score - b.score ||
        Number(a.file.status === null) - Number(b.file.status === null) ||
        a.file.path.length - b.file.path.length ||
        a.file.path.localeCompare(b.file.path),
    )
    .slice(0, MAX_FILES)
    .map(({ file }) => file)
}

/**
 * Commands for a `/` query: names that start with it, then names that contain it, then ones
 * whose description does; alphabetical within each.
 */
export function rankCommands(commands: readonly AgentCommand[], query: string): AgentCommand[] {
  const wanted = query.toLowerCase()
  const scored: { command: AgentCommand; score: number }[] = []
  for (const command of commands) {
    const name = command.name.toLowerCase()
    let score: number | null = null
    if (name.startsWith(wanted)) score = 0
    else if (name.includes(wanted)) score = 1
    else if (command.description.toLowerCase().includes(wanted)) score = 2
    if (score !== null) scored.push({ command, score })
  }
  return scored
    .toSorted((a, b) => a.score - b.score || a.command.name.localeCompare(b.command.name))
    .map(({ command }) => command)
}

/** Lower is better; `null` doesn't match. An empty query matches everything equally. */
function matchScore(path: string, query: string): number | null {
  if (query === '') return 0
  const name = path.slice(path.lastIndexOf('/') + 1)
  if (name === query) return 0
  if (name.startsWith(query)) return 1
  if (name.includes(query)) return 2
  if (path.includes(query)) return 3
  return inOrder(path, query) ? 4 : null
}

/** Whether every character of `query` appears in `path`, in order. */
function inOrder(path: string, query: string): boolean {
  let at = 0
  for (const char of query) {
    at = path.indexOf(char, at) + 1
    if (at === 0) return false
  }
  return true
}
