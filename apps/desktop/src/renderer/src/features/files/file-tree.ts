import type { FileStatus, WorktreeFile } from '@ferro/protocol'

export interface Folder {
  type: 'folder'
  name: string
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
  for (const file of files) {
    const parts = file.path.split('/')
    let folder = root
    for (const [index, name] of parts.entries()) {
      const path = parts.slice(0, index + 1).join('/')
      if (index === parts.length - 1) {
        folder.children.push({ type: 'file', name, path, status: file.status })
        break
      }
      let next = folder.children.find(
        (entry): entry is Folder => entry.type === 'folder' && entry.name === name,
      )
      if (!next) {
        next = { type: 'folder', name, path, children: [], changed: false }
        folder.children.push(next)
      }
      if (file.status !== null) next.changed = true
      folder = next
    }
  }
  sort(root)
  return root.children
}

function sort(folder: Folder): void {
  folder.children.sort((a, b) =>
    a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'folder' ? -1 : 1,
  )
  for (const entry of folder.children) if (entry.type === 'folder') sort(entry)
}

/** A row on screen: an entry at its depth. */
export interface Row {
  entry: Entry
  depth: number
}

/** The entries to show, given which folders are open. */
export function visibleRows(
  entries: readonly Entry[],
  open: ReadonlySet<string>,
  depth = 0,
): Row[] {
  return entries.flatMap((entry) => [
    { entry, depth },
    ...(entry.type === 'folder' && open.has(entry.path)
      ? visibleRows(entry.children, open, depth + 1)
      : []),
  ])
}

/** The folders that hold a changed file, which start open. */
export function changedFolders(entries: readonly Entry[]): string[] {
  return entries.flatMap((entry) =>
    entry.type === 'folder' && entry.changed ? [entry.path, ...changedFolders(entry.children)] : [],
  )
}
