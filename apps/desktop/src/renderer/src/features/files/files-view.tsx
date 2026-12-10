import type { FileStatus, Thread } from '@ferro/protocol'
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  File01Icon,
  Folder01Icon,
  Search01Icon,
} from '@hugeicons/core-free-icons'
import { useState } from 'react'

import { Icon, IconAction } from '@/components/icon'
import { useThreads } from '@/features/threads/store'
import { cn } from '@/lib/utils'

import { changedFolders, type Entry, fileTree, visibleRows } from './file-tree'
import { FileViewer } from './file-viewer'
import { openFile, useOpenedFiles } from './reveal'
import { useFile, useFiles } from './use-files'

const STATUS_MARKS: Record<FileStatus, { mark: string; label: string }> = {
  added: { mark: 'A', label: 'Added' },
  modified: { mark: 'M', label: 'Modified' },
  deleted: { mark: 'D', label: 'Deleted' },
  renamed: { mark: 'R', label: 'Renamed' },
}

/** Past this many matches the filter stops listing, as more would only bury the right one. */
const MAX_MATCHES = 200

/** A Files card's body: the thread's worktree as a tree, and the file you open. */
export function FilesView({ thread }: { thread: Thread }) {
  const version = useThreads((state) => state.transcripts[thread.id]?.seq ?? 0)
  const files = useFiles(thread.id, version)
  const opened = useOpenedFiles((state) => state.opened[thread.id] ?? null)
  const setOpened = (path: string | null) => openFile(thread.id, path)
  const [filter, setFilter] = useState('')
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set())
  const list = files.state === 'ready' ? files.value : []
  const tree = fileTree(list)
  const startOpen = new Set(changedFolders(tree))
  // A folder starts open when it holds changes; a click flips that.
  const open = new Set(
    [...startOpen, ...toggled].filter((path) => startOpen.has(path) !== toggled.has(path)),
  )
  const query = filter.trim().toLowerCase()
  const matches = query
    ? list.filter((file) => file.path.toLowerCase().includes(query)).slice(0, MAX_MATCHES)
    : []
  const openedFile = list.find((file) => file.path === opened)

  const toggle = (path: string) =>
    setToggled((current) => {
      const next = new Set(current)
      if (!next.delete(path)) next.add(path)
      return next
    })

  return (
    <div role="tabpanel" className="@container flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1">
        <div
          className={cn(
            'flex min-h-0 w-full flex-col @min-[560px]:w-60 @min-[560px]:flex-none @min-[560px]:border-r @min-[560px]:border-border',
            openedFile && 'hidden @min-[560px]:flex',
          )}
        >
          <label className="mx-2 mb-1.5 flex h-7 flex-none items-center gap-1.5 rounded-md bg-raised px-2 text-muted-foreground focus-within:ring-1 focus-within:ring-ring">
            <Icon icon={Search01Icon} />
            <input
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="Find a file"
              aria-label="Find a file"
              className="min-w-0 flex-1 bg-transparent text-[12.5px] text-foreground outline-none placeholder:text-faint"
            />
          </label>
          <div className="min-h-0 flex-1 overflow-auto px-2 pb-2 text-[12.5px]">
            {files.state === 'loading' && <Quiet>Reading the worktree…</Quiet>}
            {files.state === 'failed' && <Quiet>{files.message}</Quiet>}
            {files.state === 'ready' && list.length === 0 && <Quiet>The worktree is empty.</Quiet>}
            {query ? (
              <ul aria-label="Matching files">
                {matches.map((file) => (
                  <li key={file.path}>
                    <FileButton
                      name={file.path}
                      status={file.status}
                      depth={0}
                      chosen={file.path === opened}
                      onOpen={() => setOpened(file.path)}
                    />
                  </li>
                ))}
                {matches.length === 0 && <Quiet>No file matches.</Quiet>}
              </ul>
            ) : (
              <ul aria-label="Files">
                {visibleRows(tree, open).map(({ entry, depth }) => (
                  <li key={entry.path}>
                    <EntryButton
                      entry={entry}
                      depth={depth}
                      open={open.has(entry.path)}
                      chosen={entry.path === opened}
                      onToggle={() => toggle(entry.path)}
                      onOpen={() => setOpened(entry.path)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        {openedFile ? (
          <OpenedFile
            thread={thread}
            path={openedFile.path}
            status={openedFile.status}
            version={version}
            onClose={() => setOpened(null)}
          />
        ) : (
          <div className="hidden flex-1 place-items-center text-muted-foreground @min-[560px]:grid">
            Choose a file to read it.
          </div>
        )}
      </div>
    </div>
  )
}

function EntryButton({
  entry,
  depth,
  open,
  chosen,
  onToggle,
  onOpen,
}: {
  entry: Entry
  depth: number
  open: boolean
  chosen: boolean
  onToggle: () => void
  onOpen: () => void
}) {
  if (entry.type === 'file') {
    return (
      <FileButton
        name={entry.name}
        status={entry.status}
        depth={depth}
        chosen={chosen}
        onOpen={onOpen}
      />
    )
  }
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      style={{ paddingLeft: indent(depth) }}
      className={ROW}
    >
      <Icon icon={Folder01Icon} />
      <span className="min-w-0 flex-1 truncate">{entry.name}</span>
      {entry.changed && !open && (
        <span title="Holds changed files" className="size-1.5 rounded-full bg-primary" />
      )}
    </button>
  )
}

function FileButton({
  name,
  status,
  depth,
  chosen,
  onOpen,
}: {
  name: string
  status: FileStatus | null
  depth: number
  chosen: boolean
  onOpen: () => void
}) {
  const mark = status && STATUS_MARKS[status]
  return (
    <button
      type="button"
      aria-current={chosen}
      onClick={onOpen}
      style={{ paddingLeft: indent(depth) }}
      className={cn(ROW, chosen && 'bg-raised text-foreground')}
    >
      <Icon icon={File01Icon} />
      <span className={cn('min-w-0 flex-1 truncate', status === 'deleted' && 'line-through')}>
        {name}
      </span>
      {mark && (
        <span
          title={mark.label}
          className={cn(
            'font-mono text-[11px]',
            status === 'deleted' ? 'text-destructive' : 'text-primary',
          )}
        >
          {mark.mark}
        </span>
      )}
    </button>
  )
}

function OpenedFile({
  thread,
  path,
  status,
  version,
  onClose,
}: {
  thread: Thread
  path: string
  status: FileStatus | null
  version: number
  onClose: () => void
}) {
  const deleted = status === 'deleted'
  const content = useFile(thread.id, deleted ? null : path, version)
  const parts = path.split('/')

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-8 flex-none items-center gap-1 px-2 text-[12.5px]">
        <IconAction
          icon={ArrowLeft01Icon}
          label="Back to the files"
          onClick={onClose}
          className="@min-[560px]:hidden"
        />
        <span className="flex min-w-0 items-center gap-1 truncate px-1 text-muted-foreground">
          {parts.map((part, index) => (
            <span key={parts.slice(0, index + 1).join('/')} className="flex items-center gap-1">
              {index > 0 && <Icon icon={ArrowRight01Icon} className="size-3" />}
              <span className={cn(index === parts.length - 1 && 'text-foreground')}>{part}</span>
            </span>
          ))}
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-3 pb-3">
        {deleted && <Quiet>This file is deleted in the worktree.</Quiet>}
        {content.state === 'loading' && !deleted && <Quiet>Reading the file…</Quiet>}
        {content.state === 'failed' && <Quiet>{content.message}</Quiet>}
        {content.state === 'ready' && <FileViewer path={path} content={content.value} />}
      </div>
    </div>
  )
}

const ROW =
  'flex h-6.5 w-full items-center gap-1.5 rounded-sm pr-1.5 text-left whitespace-nowrap text-subtle-foreground hover:bg-hover'

const ROW_INSET_PX = 6
const INDENT_PX = 14

function indent(depth: number): number {
  return ROW_INSET_PX + depth * INDENT_PX
}

function Quiet({ children }: { children: string }) {
  return <p className="py-6 text-center text-muted-foreground">{children}</p>
}
