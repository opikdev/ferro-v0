import { type FSWatcher, watch } from 'node:fs'

import type { WebContents } from 'electron'

import { IpcChannel } from '../shared/api'

/** Changes this close together reach the window as one. */
export const WATCH_SETTLE_MS = 300
/** Churn that never changes what the window shows: installs, and git's own object store. */
const IGNORED = /(?:^|\/)(?:node_modules|\.git\/(?:objects|logs))(?:\/|$)/

interface Watch {
  watcher: FSWatcher
  /** Drops a change still waiting to be told. */
  cancel: () => void
}

const watching = new Map<WebContents, Map<string, Watch>>()

/**
 * Tells `window` when anything under the folder at `path` changes, so a worktree's files and
 * changes stay current while something other than the agent edits them. A folder that isn't
 * there, such as a removed worktree, is left alone.
 */
export function watchFolder(window: WebContents, path: string): void {
  const folders = foldersOf(window)
  if (folders.has(path)) return
  let pending: ReturnType<typeof setTimeout> | undefined
  const tell = () => {
    pending = undefined
    if (!window.isDestroyed()) window.send(IpcChannel.folderChanged, path)
  }
  let watcher: FSWatcher
  try {
    watcher = watch(path, { recursive: true }, (_event, name) => {
      if (name === null || !IGNORED.test(name)) pending ??= setTimeout(tell, WATCH_SETTLE_MS)
    })
  } catch (error) {
    if (isMissing(error)) return
    throw error
  }
  // The folder went away under the watch; the window learns that from the daemon.
  watcher.on('error', () => unwatchFolder(window, path))
  folders.set(path, { watcher, cancel: () => clearTimeout(pending) })
}

export function unwatchFolder(window: WebContents, path: string): void {
  const entry = watching.get(window)?.get(path)
  if (!entry) return
  entry.cancel()
  entry.watcher.close()
  watching.get(window)?.delete(path)
}

function foldersOf(window: WebContents): Map<string, Watch> {
  let folders = watching.get(window)
  if (!folders) {
    const created = new Map<string, Watch>()
    folders = created
    watching.set(window, created)
    window.once('destroyed', () => {
      for (const path of created.keys()) unwatchFolder(window, path)
      watching.delete(window)
    })
  }
  return folders
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}
