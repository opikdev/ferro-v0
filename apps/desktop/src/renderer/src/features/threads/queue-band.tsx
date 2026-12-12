import type { QueuedPrompt, Thread } from '@ferro/protocol'
import {
  Attachment01Icon,
  Cancel01Icon,
  Clock01Icon,
  PauseIcon,
  PencilEdit02Icon,
} from '@hugeicons/core-free-icons'
import { type KeyboardEvent, useState } from 'react'

import { Icon, IconAction } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { Item } from '@/components/ui/item'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

import { editQueued, removeQueued, resumeQueue, sendQueuedNow } from './store'

/** Rows shown before the rest fold under "N more". */
const SHOWN_ROWS = 3

/** The messages waiting for the thread's work to end, sent one at a time in this order. */
export function QueueBand({
  thread,
  running,
  steers,
}: {
  thread: Thread
  running: boolean
  /** The running turn takes a message, so Send now hands it over without stopping anything. */
  steers: boolean
}) {
  const { prompts, paused } = thread.queue
  const [editing, setEditing] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  if (prompts.length === 0) return null
  const shown = open ? prompts : prompts.slice(0, SHOWN_ROWS)
  const hidden = prompts.length - shown.length
  const sendNow = steers
    ? 'Adds it to the running turn'
    : running
      ? 'Stops the work and sends it'
      : 'Sends it now'

  return (
    <section aria-label="Queued messages" className="px-1.5 py-1">
      {paused && (
        <div className="flex h-7 items-center gap-2 px-1.5 text-[12px] text-subtle-foreground">
          <Icon icon={PauseIcon} size="xs" />
          <span className="flex-1">Waiting after the stop</span>
          <Button size="pick" variant="ghost" onClick={() => resumeQueue(thread.id)}>
            Resume
          </Button>
        </div>
      )}
      <ul>
        {shown.map((queued) =>
          editing === queued.id ? (
            <EditRow
              key={queued.id}
              queued={queued}
              onDone={(prompt) => {
                if (prompt !== null && prompt !== queued.prompt) {
                  editQueued(thread.id, queued.id, prompt)
                }
                setEditing(null)
              }}
            />
          ) : (
            <Item
              key={queued.id}
              size="xs"
              render={<li />}
              className="group/queued h-7.5 flex-nowrap gap-2 border-0 py-0 pr-0 pl-1.5 hover:bg-hover"
            >
              <Icon icon={Clock01Icon} size="xs" className="text-faint" />
              <span className="min-w-0 flex-1 truncate text-subtle-foreground">
                {queued.prompt}
              </span>
              {queued.attachments.length > 0 && (
                <span
                  title={queued.attachments.map((each) => each.name).join(', ')}
                  className="inline-flex shrink-0 items-center gap-1 text-faint tabular-nums"
                >
                  <Icon icon={Attachment01Icon} size="xs" />
                  {queued.attachments.length}
                </span>
              )}
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      size="pick"
                      variant="ghost"
                      onClick={() => sendQueuedNow(thread.id, queued.id)}
                    />
                  }
                >
                  Send now
                </TooltipTrigger>
                <TooltipContent>{sendNow}</TooltipContent>
              </Tooltip>
              <IconAction
                icon={PencilEdit02Icon}
                label="Edit"
                onClick={() => setEditing(queued.id)}
              />
              <IconAction
                icon={Cancel01Icon}
                label="Remove"
                onClick={() => removeQueued(thread.id, queued.id)}
              />
            </Item>
          ),
        )}
      </ul>
      {hidden > 0 && (
        <Button size="pick" variant="link" className="px-1.5" onClick={() => setOpen(true)}>
          {hidden} more
        </Button>
      )}
    </section>
  )
}

/** Edits a queued message in place: ↵ saves, Esc keeps it as it was. */
function EditRow({
  queued,
  onDone,
}: {
  queued: QueuedPrompt
  onDone: (prompt: string | null) => void
}) {
  const [draft, setDraft] = useState(queued.prompt)
  const ready = draft.trim() !== ''
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault()
      onDone(null)
    } else if (event.key === 'Enter' && !event.shiftKey && ready) {
      event.preventDefault()
      onDone(draft.trim())
    }
  }
  return (
    <Item
      size="xs"
      render={<li />}
      className="my-1 flex-col items-stretch gap-1.5 border-0 bg-hover p-1.5"
    >
      <Textarea
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- editing starts on the user's request
        autoFocus
        aria-label="Edit queued message"
        value={draft}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onKeyDown={onKeyDown}
        onFocus={(event) => event.currentTarget.setSelectionRange(draft.length, draft.length)}
        className="max-h-[8lh] min-h-0 resize-none rounded-none border-0 bg-transparent px-1 py-0 text-[12.5px] leading-normal focus-visible:ring-0 md:text-[12.5px] dark:bg-transparent"
      />
      <div className="flex justify-end gap-1">
        <Button size="pick" variant="ghost" onClick={() => onDone(null)}>
          Cancel
        </Button>
        <Button
          size="pick"
          variant="secondary"
          disabled={!ready}
          onClick={() => onDone(draft.trim())}
        >
          Save
        </Button>
      </div>
    </Item>
  )
}
