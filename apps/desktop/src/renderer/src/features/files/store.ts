import type { ThreadId } from '@ferro/protocol'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { useLayout } from '@/features/layout/store'

import { ancestors } from './file-tree'

/** Lines picked in the open file, first to last, both counted from 1. */
export interface Lines {
  start: number
  end: number
}

/** What a thread's Files card shows; kept while the card is closed, so reopening it restores it. */
export interface FilesPlace {
  /** The open file, by path from the worktree's root. */
  opened: string | null
  lines: Lines | null
  /** The open folders, once the user has opened or closed one; before that, those holding changes. */
  folders: readonly string[] | null
  changedOnly: boolean
}

const NOWHERE: FilesPlace = { opened: null, lines: null, folders: null, changedOnly: false }

interface FilesState {
  places: Partial<Record<ThreadId, FilesPlace>>
  /** Long lines wrap rather than scroll; the user's choice for every file. */
  wrap: boolean
  /** Markdown shows rendered rather than as its source. */
  renderMarkdown: boolean
}

const STORAGE_KEY = 'ferro.files'

export const useFiles = create<FilesState>()(
  persist((): FilesState => ({ places: {}, wrap: false, renderMarkdown: true }), {
    name: STORAGE_KEY,
    partialize: ({ wrap, renderMarkdown }) => ({ wrap, renderMarkdown }),
  }),
)

export function useFilesPlace(thread: ThreadId): FilesPlace {
  return useFiles((state) => state.places[thread] ?? NOWHERE)
}

function update(thread: ThreadId, change: (place: FilesPlace) => Partial<FilesPlace>): void {
  useFiles.setState((state) => {
    const place = state.places[thread] ?? NOWHERE
    return { places: { ...state.places, [thread]: { ...place, ...change(place) } } }
  })
}

/** Opens `path`, picking `lines` in it, with the folders above it open. */
export function openFile(thread: ThreadId, path: string | null, lines: Lines | null = null): void {
  update(thread, ({ folders }) => ({
    opened: path,
    lines,
    folders: folders && path ? [...new Set([...folders, ...ancestors(path)])] : folders,
  }))
}

export function pickLines(thread: ThreadId, lines: Lines | null): void {
  update(thread, () => ({ lines }))
}

export function setFolders(thread: ThreadId, folders: readonly string[]): void {
  update(thread, () => ({ folders }))
}

export function setChangedOnly(thread: ThreadId, changedOnly: boolean): void {
  update(thread, () => ({ changedOnly }))
}

export function toggleWrap(): void {
  useFiles.setState((state) => ({ wrap: !state.wrap }))
}

export function setRenderMarkdown(renderMarkdown: boolean): void {
  useFiles.setState({ renderMarkdown })
}

/** Opens `path` in a Files card, at `line` when given, bringing one on screen beside the thread. */
export function revealFile(thread: ThreadId, path: string, line?: number): void {
  openFile(thread, path, line ? { start: line, end: line } : null)
  useLayout.getState().show('files')
}
