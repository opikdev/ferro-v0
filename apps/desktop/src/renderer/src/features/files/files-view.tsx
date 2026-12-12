import type { Thread } from '@ferro/protocol'
import { FolderOpenIcon } from '@hugeicons/core-free-icons'
import { useRef, useState } from 'react'

import { Icon } from '@/components/icon'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { useKeys } from '@/features/commands/use-keymap'
import { usePlaceCommand } from '@/features/layout/use-place-command'
import { cn } from '@/lib/utils'

import { formatChord } from '../../../../shared/commands'
import { findInFocusedCode } from './code-view'
import { FilePane } from './file-pane'
import { FileTreeView } from './file-tree-view'
import { openFile, toggleWrap, useFilesPlace } from './store'
import { useFileList } from './use-files'
import { useWorktreeVersion } from './use-worktree-version'

/** A Files card's body: the thread's worktree as a tree, and the file you open. */
export function FilesView({ thread }: { thread: Thread }) {
  const [refreshes, setRefreshes] = useState(0)
  const version = useWorktreeVersion(thread) + refreshes
  const files = useFileList(thread.id, version)
  const place = useFilesPlace(thread.id)
  const list = files.state === 'ready' ? files.value : []
  const opened = list.find((file) => file.path === place.opened)
  const root = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [findKeys] = useKeys('find')
  const note =
    files.state === 'loading'
      ? 'Reading the worktree…'
      : files.state === 'failed'
        ? files.message
        : list.length === 0
          ? 'The worktree has no files yet.'
          : null

  usePlaceCommand('find', root, () => {
    // In the code, ⌘F finds in the file; anywhere else in the card it finds a file.
    if (findInFocusedCode()) return
    // A narrow card shows the tree again to search it.
    if (opened) openFile(thread.id, null)
    requestAnimationFrame(() => search.current?.select())
  })
  usePlaceCommand('refresh', root, () => setRefreshes((count) => count + 1))
  usePlaceCommand('toggleWrap', root, toggleWrap, () => opened !== undefined)
  usePlaceCommand(
    'copyRelativePath',
    root,
    () => {
      if (opened) void window.ferro.copyText(opened.path)
    },
    // Text the user selected keeps ⌥⌘C for itself.
    () => opened !== undefined && window.getSelection()?.isCollapsed !== false,
  )

  return (
    <div ref={root} role="tabpanel" className="@container flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1">
        <div
          className={cn(
            'flex min-h-0 w-full flex-col @min-[560px]:w-60 @min-[560px]:flex-none @min-[560px]:border-r @min-[560px]:border-border',
            opened && 'hidden @min-[560px]:flex',
          )}
        >
          <FileTreeView
            thread={thread}
            files={list}
            place={place}
            note={note}
            onOpen={(path) => openFile(thread.id, path)}
            search={search}
          />
        </div>
        {opened ? (
          <FilePane
            thread={thread}
            file={opened}
            place={place}
            version={version}
            onBack={() => openFile(thread.id, null)}
          />
        ) : (
          <Empty className="hidden gap-1 p-0 @min-[560px]:flex">
            <EmptyHeader className="max-w-none">
              <EmptyMedia className="text-faint">
                <Icon icon={FolderOpenIcon} size="lg" />
              </EmptyMedia>
              <EmptyTitle>Choose a file to read it</EmptyTitle>
              {findKeys && (
                <EmptyDescription>
                  Or press {formatChord(findKeys)} to find one by name.
                </EmptyDescription>
              )}
            </EmptyHeader>
          </Empty>
        )}
      </div>
    </div>
  )
}
