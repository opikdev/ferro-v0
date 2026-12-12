import type { FileStatus, Thread } from '@ferro/protocol'
import { useEffect, useRef, useState } from 'react'

import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
} from '@/components/ui/context-menu'
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
} from '@/components/ui/dropdown-menu'
import { showChange } from '@/features/changes/selection'
import { useKeys } from '@/features/commands/use-keymap'
import { showError } from '@/features/notices/show'
import { useEditors } from '@/features/sidebar/editors'

import { EDITORS } from '../../../../shared/api'
import { formatChord } from '../../../../shared/commands'
import { addToMessage, fullPath } from './file-actions'

/** How long "Copied" shows before the menu closes. */
const COPIED_MS = 700

/**
 * Closes a menu, then runs what was picked once it has finished closing: a closing menu takes
 * focus back to its trigger, so an action that moves focus, such as into the message box, waits.
 */
export function useCloseThen(close: () => void) {
  const pending = useRef<(() => void) | null>(null)
  return {
    done: (then?: () => void) => {
      pending.current = then ?? null
      close()
    },
    onOpenChangeComplete: (open: boolean) => {
      if (open) return
      pending.current?.()
      pending.current = null
    },
  }
}

const MENU_PARTS = {
  dropdown: {
    Item: DropdownMenuItem,
    Separator: DropdownMenuSeparator,
    Shortcut: DropdownMenuShortcut,
  },
  context: {
    Item: ContextMenuItem,
    Separator: ContextMenuSeparator,
    Shortcut: ContextMenuShortcut,
  },
} as const

export interface MenuTarget {
  path: string
  folder: boolean
  status: FileStatus | null
}

/** What a file or folder offers, in the tree's right-click menu and the viewer's `⋯` menu. */
export function FileMenuItems({
  thread,
  target,
  line,
  onDone,
  inDiff = false,
  menu = 'dropdown',
}: {
  thread: Thread
  target: MenuTarget
  /** Where editors open the file, such as the first picked line. */
  line?: number | undefined
  /** Closes the menu, then runs `then`; see `useCloseThen`. */
  onDone: (then?: () => void) => void
  /** The menu is in the file's diff already, so it doesn't offer to show it. */
  inDiff?: boolean
  /** Which menu holds the items: the viewer's `⋯` (a dropdown) or the tree's right-click. */
  menu?: keyof typeof MENU_PARTS
}) {
  const { Item, Separator, Shortcut } = MENU_PARTS[menu]
  const editors = useEditors()
  const [copied, setCopied] = useState<'path' | 'relative' | null>(null)
  useEffect(() => {
    if (copied === null) return
    const timer = setTimeout(onDone, COPIED_MS)
    return () => clearTimeout(timer)
  }, [copied, onDone])
  const full = fullPath(thread, target.path)
  const copy = (what: 'path' | 'relative', text: string) => {
    void window.ferro.copyText(text).then(() => setCopied(what))
  }
  const run = (action: () => Promise<void> | void, failure: string) => () =>
    onDone(() => {
      Promise.resolve(action()).catch((error: unknown) =>
        showError(failure, error instanceof Error ? error.message : ''),
      )
    })
  const name = target.path.split('/').at(-1) ?? target.path
  const [relativeKeys] = useKeys('copyRelativePath')

  return (
    <>
      {target.status !== 'deleted' &&
        editors.map((editor) => (
          <Item
            key={editor}
            onClick={run(
              () => window.ferro.openInEditor(editor, full, line),
              `Couldn't open “${name}” in ${EDITORS[editor].name}`,
            )}
          >
            Open in {EDITORS[editor].name}
          </Item>
        ))}
      {!target.folder && target.status !== 'deleted' && (
        <Item onClick={run(() => window.ferro.openPath(full), `Couldn't open “${name}”`)}>
          Open in default app
        </Item>
      )}
      {target.status !== 'deleted' && (
        <Item onClick={run(() => window.ferro.revealPath(full), `Couldn't show “${name}”`)}>
          Reveal in Finder
        </Item>
      )}
      <Separator />
      <Item closeOnClick={false} onClick={() => copy('path', full)}>
        {copied === 'path' ? 'Copied' : 'Copy path'}
      </Item>
      <Item closeOnClick={false} onClick={() => copy('relative', target.path)}>
        {copied === 'relative' ? 'Copied' : 'Copy relative path'}
        {relativeKeys && <Shortcut>{formatChord(relativeKeys)}</Shortcut>}
      </Item>
      {!target.folder && (
        <>
          <Separator />
          <Item onClick={run(() => addToMessage(thread.id, target.path), '')}>Add to message</Item>
          {target.status !== null && !inDiff && (
            <Item onClick={run(() => showChange(thread.id, target.path), '')}>Show diff</Item>
          )}
        </>
      )}
    </>
  )
}
