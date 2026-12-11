import type { FileStatus, WorktreeFile } from '@ferro/protocol'

export interface Folder {
  type: 'folder'
  /** A chain of folders that each hold only the next shows as one, named `a/b/c`. */
  name: string
  /** The deepest folder's path in a chain. */
  path: string
  children: Entry[]
  /** Some file inside has changed, so the folder starts open. */
  changed: boolean
}

export interface FileEntry {
  type: 'file'
  name: string
  path: string
  status: FileStatus | null
}

export type Entry = Folder | FileEntry

/** The worktree's files as folders, folders first and each level sorted by name. */
export function fileTree(files: readonly WorktreeFile[]): Entry[] {
  const root: Folder = { type: 'folder', name: '', path: '', children: [], changed: false }
  const folders = new Map<string, Folder>([['', root]])
  for (const file of files) {
    const parts = file.path.split('/')
    let folder = root
    for (const [index, name] of parts.entries()) {
      const path = parts.slice(0, index + 1).join('/')
      if (index === parts.length - 1) {
        folder.children.push({ type: 'file', name, path, status: file.status })
        break
      }
      let next = folders.get(path)
      if (!next) {
        next = { type: 'folder', name, path, children: [], changed: false }
        folders.set(path, next)
        folder.children.push(next)
      }
      if (file.status !== null) next.changed = true
      folder = next
    }
  }
  return root.children.map(chain).toSorted(byKindThenName)
}

/** Folds folders that hold only one folder into it, and sorts each level. */
function chain(entry: Entry): Entry {
  if (entry.type === 'file') return entry
  let folder = entry
  for (let only = folder.children[0]; folder.children.length === 1 && only?.type === 'folder';) {
    folder = { ...only, name: `${folder.name}/${only.name}` }
    only = folder.children[0]
  }
  return { ...folder, children: folder.children.map(chain).toSorted(byKindThenName) }
}

function byKindThenName(a: Entry, b: Entry): number {
  if (a.type !== b.type) return a.type === 'folder' ? -1 : 1
  return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
}

/** A row on screen: an entry at its depth, under the folder row `parent`. */
export interface Row {
  entry: Entry
  depth: number
  parent: string | null
}

/** The entries to show, given which folders are open. */
export function visibleRows(
  entries: readonly Entry[],
  open: ReadonlySet<string>,
  depth = 0,
  parent: string | null = null,
): Row[] {
  return entries.flatMap((entry) => [
    { entry, depth, parent },
    ...(entry.type === 'folder' && open.has(entry.path)
      ? visibleRows(entry.children, open, depth + 1, entry.path)
      : []),
  ])
}

/** The folders that hold a changed file, which start open. */
export function changedFolders(entries: readonly Entry[]): string[] {
  return entries.flatMap((entry) =>
    entry.type === 'folder' && entry.changed ? [entry.path, ...changedFolders(entry.children)] : [],
  )
}

/** Every folder in `entries`, at any depth. */
export function allFolders(entries: readonly Entry[]): string[] {
  return entries.flatMap((entry) =>
    entry.type === 'folder' ? [entry.path, ...allFolders(entry.children)] : [],
  )
}

/** The folders above `path`, outermost first: `a/b/c.ts` is in `a` and `a/b`. */
export function ancestors(path: string): string[] {
  const parts = path.split('/').slice(0, -1)
  return parts.map((_, index) => parts.slice(0, index + 1).join('/'))
}
