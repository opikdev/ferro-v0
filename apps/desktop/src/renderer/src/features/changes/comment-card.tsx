import type { ThreadId } from '@ferro/protocol'
import { Cancel01Icon, PencilEdit02Icon, UserIcon } from '@hugeicons/core-free-icons'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'

import { Icon, IconAction } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Textarea } from '@/components/ui/textarea'
import { toast } from '@/components/ui/toast'
import { cn } from '@/lib/utils'

import {
  type LineComment,
  removeComment,
  restoreComment,
  updateComment,
  useReview,
} from './comments'

const UNDO_REMOVE_MS = 5000

/** A comment waiting to go to the agent, under the lines it is about. */
export function CommentCard({
  thread,
  comment,
  className,
}: {
  thread: ThreadId
  comment: LineComment
  className?: string | undefined
}) {
  const [editing, setEditing] = useState(false)
  if (editing)
    return (
      <CommentForm
        initial={comment.text}
        className={className}
        onCancel={() => setEditing(false)}
        onSave={(text) => {
          updateComment(thread, comment.id, text)
          setEditing(false)
        }}
      />
    )
  return (
    <div
      onDoubleClick={() => setEditing(true)}
      className={cn(
        'group/comment mx-3 my-1.5 max-w-160 rounded-lg bg-raised px-2.5 py-2 font-sans text-[12.5px] leading-normal tracking-normal whitespace-pre-wrap text-foreground',
        className,
      )}
    >
      <div className="mb-0.5 flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
        <Icon icon={UserIcon} />
        You · draft
        <span className="ml-auto flex opacity-0 group-hover/comment:opacity-100 has-focus-visible:opacity-100">
          <IconAction
            icon={PencilEdit02Icon}
            label="Edit comment"
            onClick={() => setEditing(true)}
          />
          <IconAction
            icon={Cancel01Icon}
            label="Remove comment"
            onClick={() => removeWithUndo(thread, comment)}
          />
        </span>
      </div>
      {comment.text}
    </div>
  )
}

/** Removes a comment, with a moment to take that back. */
function removeWithUndo(thread: ThreadId, comment: LineComment): void {
  const at = (useReview.getState().comments[thread] ?? []).findIndex(
    (each) => each.id === comment.id,
  )
  removeComment(thread, comment.id)
  const id = toast.add({
    type: 'info',
    title: 'Comment removed',
    timeout: UNDO_REMOVE_MS,
    actionProps: {
      children: 'Undo',
      onClick: () => {
        toast.close(id)
        restoreComment(thread, comment, at)
      },
    },
  })
}

/** Writes a comment: ⌘↵ saves it, Esc lets it go. */
export function CommentForm({
  initial = '',
  className,
  onSave,
  onCancel,
}: {
  initial?: string
  className?: string | undefined
  onSave: (text: string) => void
  onCancel: () => void
}) {
  const [text, setText] = useState(initial)
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const field = input.current
    field?.focus()
    field?.setSelectionRange(field.value.length, field.value.length)
  }, [])
  const save = () => {
    if (text.trim() !== '') onSave(text.trim())
  }
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Keys typed here are text, not the diff's shortcuts.
    event.stopPropagation()
    if (event.key === 'Escape') onCancel()
    if (event.key === 'Enter' && event.metaKey && !event.shiftKey) {
      event.preventDefault()
      save()
    }
  }

  return (
    <div
      className={cn(
        'mx-3 my-1.5 max-w-160 rounded-lg bg-raised p-2 font-sans text-[12.5px] tracking-normal',
        className,
      )}
    >
      <Textarea
        ref={input}
        value={text}
        rows={3}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        aria-label="Comment"
        placeholder="What should change here?"
        // Inline, so the baseline gap below it spaces off the buttons.
        className="inline-block field-sizing-fixed min-h-0 resize-none rounded-none border-0 p-0 text-[12.5px] leading-normal text-foreground ring-0 placeholder:text-faint focus-visible:ring-0 md:text-[12.5px] dark:bg-transparent"
      />
      <div className="flex items-center justify-end gap-1.5">
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        {text.trim() !== '' && (
          <Button onClick={save}>
            {initial === '' ? 'Add comment' : 'Save'}
            <Kbd>⌘↵</Kbd>
          </Button>
        )}
      </div>
    </div>
  )
}
