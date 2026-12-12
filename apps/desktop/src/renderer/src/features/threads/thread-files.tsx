import type { Thread, ThreadId, WorktreeFile } from '@ferro/protocol'
import { createContext, type ReactNode, use, useMemo } from 'react'

import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useFetched } from '@/features/daemon/use-fetched'
import { FileIcon } from '@/features/files/file-icon'
import { revealFile } from '@/features/files/store'

/** The worktree files a thread's messages may name, so a name that exists can open its file. */
interface ThreadFiles {
  thread: ThreadId
  root: string
  paths: ReadonlySet<string>
  /** With what changed in the worktree, for `@` to list first. */
  files: readonly WorktreeFile[]
}

const NO_FILES: readonly WorktreeFile[] = []

const FilesContext = createContext<ThreadFiles | null>(null)

/** A trailing `:42` or `:42:7` points at a line (and column, which the Files card leaves aside). */
const LINE_SUFFIX = /:(\d+)(?::\d+)?$/

export function ThreadFilesProvider({
  thread,
  version,
  children,
}: {
  thread: Thread
  /** Moves as the agent works, so new files become links too. */
  version: number
  children: ReactNode
}) {
  // A goal has no worktree; its tasks each do.
  const key = thread.kind === 'goal' ? null : thread.id
  const files = useFetched(
    key,
    () => window.ferro.request('files.list', { thread: thread.id }),
    version,
  )
  const listed = files.state === 'ready' ? files.value : null
  const value = useMemo(
    () => ({
      thread: thread.id,
      root: thread.worktree.path,
      paths: new Set(listed?.map((file) => file.path)),
      files: listed ?? NO_FILES,
    }),
    [thread.id, thread.worktree.path, listed],
  )
  return <FilesContext value={value}>{children}</FilesContext>
}

/** The open thread's worktree files, outside a thread nothing. */
export function useThreadFiles(): ThreadFiles | null {
  return use(FilesContext)
}

/** The worktree path `text` names, if it names a file that exists there. */
export function resolvePath(text: string, root: string, paths: ReadonlySet<string>): string | null {
  const bare = text.trim().replace(LINE_SUFFIX, '').replace(/^\.\//, '')
  const prefix = root.endsWith('/') ? root : `${root}/`
  const path = bare.startsWith(prefix) ? bare.slice(prefix.length) : bare
  return paths.has(path) ? path : null
}

/** The line a trailing `:42` or `:42:7` points at, if `text` ends with one. */
export function lineOf(text: string): number | undefined {
  const line = LINE_SUFFIX.exec(text.trim())?.[1]
  return line ? Number(line) : undefined
}

/** `children` as a link to the file `text` names, or as `fallback` when it names none. */
export function FileLink({
  text,
  children,
  fallback,
}: {
  text: string
  children: ReactNode
  fallback: ReactNode
}) {
  const files = use(FilesContext)
  const path = files && resolvePath(text, files.root, files.paths)
  if (!files || !path) return fallback
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="secondary"
            onClick={() => revealFile(files.thread, path, lineOf(text))}
            className="h-auto max-w-full items-baseline gap-1 rounded-xs bg-raised px-1.25 py-px align-baseline font-mono text-[12px] font-normal tracking-normal text-foreground decoration-muted-foreground underline-offset-2 outline-none hover:bg-raised hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
          />
        }
      >
        <FileIcon name={path.split('/').at(-1) ?? path} className="relative top-0.5 size-3" />
        <span className="truncate">{children}</span>
      </TooltipTrigger>
      <TooltipContent>{`Open ${path}`}</TooltipContent>
    </Tooltip>
  )
}
