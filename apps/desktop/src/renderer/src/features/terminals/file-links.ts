/** A path printed in a terminal, such as `src/app.ts:12:5` in a stack trace. */
export interface FileLink {
  /** Where it starts and ends in the line, counted in characters. */
  start: number
  end: number
  /** The path inside the worktree. */
  path: string
  line?: number
}

// A path with a folder in it, or any file name followed by a line number: `src/a.ts`,
// `./a.ts:3`, `/abs/worktree/a.ts:3:7`, `a.ts:3`.
// A URL's path reads as an absolute path outside the worktree, so it is left out.
const PATH = /((?:\.\.?\/|\/)?[\w@+-][\w@.+-]*(?:\/[\w@.+-]+)*)(?::(\d+)(?::\d+)?)?/g

/** The worktree files `text` names, with their line when it gives one. */
export function fileLinks(text: string, worktree: string): FileLink[] {
  const root = worktree.replace(/\/$/, '')
  const links: FileLink[] = []
  for (const match of text.matchAll(PATH)) {
    const [whole, printed = '', line] = match
    const named = printed.includes('/') || line !== undefined
    const path = inWorktree(printed.replace(/[.,;:]+$/, ''), root)
    if (!named || path === null || !/\.[A-Za-z]|\//.test(path)) continue
    const trimmed = whole.length - (printed.length - printed.replace(/[.,;:]+$/, '').length)
    links.push({
      start: match.index,
      end: match.index + (line === undefined ? trimmed : whole.length),
      path,
      ...(line !== undefined && { line: Number(line) }),
    })
  }
  return links
}

/** The path relative to the worktree, or `null` when it points outside it. */
function inWorktree(path: string, root: string): string | null {
  if (path.startsWith(`${root}/`)) return path.slice(root.length + 1)
  if (path.startsWith('/') || path.startsWith('../')) return null
  return path.startsWith('./') ? path.slice(2) : path
}
