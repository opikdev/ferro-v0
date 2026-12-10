import type { Thread } from '@ferro/protocol'
import { useRef, useState } from 'react'

import { Input } from '@/components/ui/input'
import { renameThread } from '@/features/threads/manage'

import { useSidebarUi } from './store'
import { oneLine } from './truncated-title'

/** ferrod's limit; typing simply stops there. */
const MAX_TITLE_CHARS = 120

function finish(thread: Thread): void {
  useSidebarUi.setState({ renaming: null })
  // Back to the row, so the arrow keys carry on from where the rename was.
  requestAnimationFrame(() =>
    document.querySelector<HTMLElement>(`[data-row="${thread.id}"]`)?.focus(),
  )
}

/** Sits exactly where the title was, in the same type, so the row doesn't move. */
export function RenameField({ thread }: { thread: Thread }) {
  const [title, setTitle] = useState(() => oneLine(thread.title))
  // Esc ends the rename too; the blur that follows mustn't save it.
  const ended = useRef(false)
  const end = (save: boolean) => {
    if (ended.current) return
    ended.current = true
    finish(thread)
    if (save) void renameThread(thread.id, title)
  }

  return (
    <Input
      // oxlint-disable-next-line jsx-a11y/no-autofocus -- renaming starts on the user's request
      autoFocus
      aria-label="Rename thread"
      value={title}
      maxLength={MAX_TITLE_CHARS}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setTitle(event.currentTarget.value)}
      onBlur={() => end(true)}
      onKeyDown={(event) => {
        // The list's own keys (E, P, arrows) mustn't act while typing.
        event.stopPropagation()
        if (event.key === 'Enter') {
          event.preventDefault()
          end(true)
        } else if (event.key === 'Escape') {
          event.preventDefault()
          end(false)
        }
      }}
      // Same line box as the title it replaces, so the row doesn't move.
      className="-mx-1 h-4.5 flex-1 rounded-xs border-ring px-0.75 py-0 leading-4.5"
    />
  )
}
