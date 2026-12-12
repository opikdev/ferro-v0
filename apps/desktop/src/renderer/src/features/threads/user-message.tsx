import type { Attachment } from '@ferro/protocol'
import {
  ArrowTurnBackwardIcon,
  Copy01Icon,
  PencilEdit02Icon,
  Tick02Icon,
} from '@hugeicons/core-free-icons'
import { type KeyboardEvent, useState } from 'react'

import { Icon, IconAction } from '@/components/icon'
import { Bubble, BubbleContent } from '@/components/ui/bubble'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

import { when } from './ago'
import { AttachmentChips } from './attachment-chips'

const TIME = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
/** How long a copy button shows its tick. */
const COPIED_MS = 1200

/** What the user can do to a message they sent, when the thread allows it. */
export interface MessageActions {
  /** Takes the message back with everything after it. */
  rewind: () => void
  /** Sends `text` and `attachments` in the message's place. */
  resend: (text: string, attachments: readonly Attachment[]) => void
  /** How many of the user's messages come after this one. */
  later: number
}

/** The user's message: its time, Copy, and, when the thread can go back, Edit and Rewind. */
const NO_ATTACHMENTS: readonly Attachment[] = []

export function UserMessage({
  text,
  attachments = NO_ATTACHMENTS,
  at,
  holder,
  actions,
}: {
  text: string
  attachments?: readonly Attachment[]
  at: number | null
  /** Marks the bubble for search. */
  holder: string | null
  actions: MessageActions | null
}) {
  const [editing, setEditing] = useState(false)
  if (editing && actions) {
    return (
      <EditMessage
        text={text}
        attachments={attachments}
        later={actions.later}
        onCancel={() => setEditing(false)}
        onResend={(edited, kept) => {
          setEditing(false)
          actions.resend(edited, kept)
        }}
      />
    )
  }
  return (
    <div className="group/message mt-2.5 flex flex-col items-end">
      {attachments.length > 0 && (
        <div className="mb-1.5 flex max-w-[82%] justify-end">
          <AttachmentChips attachments={attachments} />
        </div>
      )}
      <Bubble
        align="end"
        variant="muted"
        className="max-w-[82%] *:data-[slot=bubble-content]:bg-raised"
      >
        <BubbleContent
          data-search={holder ?? undefined}
          className="rounded-3xl border-0 px-3.25 py-2.25 text-[13.5px] leading-[1.55] whitespace-pre-wrap"
        >
          {text}
        </BubbleContent>
      </Bubble>
      {/* In the flow: the scroller's items clip what's drawn outside them. */}
      <div className="mt-0.5 flex h-6 items-center gap-0.5 opacity-0 transition-opacity duration-(--duration-base) group-focus-within/message:opacity-100 group-hover/message:opacity-100 has-data-popup-open:opacity-100">
        {at !== null && <MessageTime at={at} className="mr-1" />}
        <CopyText text={text} label="Copy message" />
        {actions && (
          <>
            <IconAction
              icon={PencilEdit02Icon}
              label="Edit and resend"
              className="-my-1 size-6"
              onClick={() => setEditing(true)}
            />
            <RewindButton later={actions.later} onRewind={actions.rewind} />
          </>
        )}
      </div>
    </div>
  )
}

function laterNote(later: number): string {
  return later === 0
    ? 'The files go back to how they were before it.'
    : `The ${later === 1 ? 'message' : `${later} messages`} after it go too, and the files go back to how they were before it.`
}

function RewindButton({ later, onRewind }: { later: number; onRewind: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Rewind to before this message"
                  className="-my-1 size-6"
                />
              }
            />
          }
        >
          <Icon icon={ArrowTurnBackwardIcon} />
        </TooltipTrigger>
        <TooltipContent>Rewind to before this message</TooltipContent>
      </Tooltip>
      <PopoverContent side="bottom" align="end" className="w-76 gap-1.5 p-3.5">
        <p className="font-medium">Go back to before this message?</p>
        <p className="text-[12.5px] leading-[1.5] text-subtle-foreground">
          This message goes. {laterNote(later)}
        </p>
        <div className="mt-1.5 flex justify-end gap-1.5">
          <Button variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={() => {
              setOpen(false)
              onRewind()
            }}
          >
            Go back
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** The message as a box to change, in its bubble's place; ⌘↵ resends, Esc cancels. */
function EditMessage({
  text,
  attachments,
  later,
  onCancel,
  onResend,
}: {
  text: string
  attachments: readonly Attachment[]
  later: number
  onCancel: () => void
  onResend: (text: string, attachments: readonly Attachment[]) => void
}) {
  const [draft, setDraft] = useState(text)
  const [kept, setKept] = useState(attachments)
  const ready = draft.trim() !== ''
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onCancel()
    } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && ready) {
      event.preventDefault()
      onResend(draft.trim(), kept)
    }
  }
  return (
    <Card className="mt-2.5 mb-1.5 ml-auto w-[82%] gap-2 rounded-3xl border border-ring/40 bg-raised p-2.5 text-[length:inherit] shadow-none">
      {kept.length > 0 && (
        <AttachmentChips
          attachments={kept}
          onRemove={(gone) => setKept(kept.filter((each) => each.id !== gone.id))}
        />
      )}
      <Textarea
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- editing starts on the user's request
        autoFocus
        aria-label="Edit message"
        value={draft}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onKeyDown={onKeyDown}
        onFocus={(event) => event.currentTarget.setSelectionRange(draft.length, draft.length)}
        className="max-h-[12lh] min-h-0 resize-none rounded-none border-0 bg-transparent px-1 py-0.5 text-[13.5px] leading-[1.55] focus-visible:ring-0 md:text-[13.5px] dark:bg-transparent"
      />
      <p className="px-1 text-[12px] text-muted-foreground">
        Resending takes this message back. {laterNote(later)}
      </p>
      <div className="flex justify-end gap-1.5">
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button disabled={!ready} onClick={() => onResend(draft.trim(), kept)}>
          Resend
        </Button>
      </div>
    </Card>
  )
}

/** When a message was sent, as a time of day; the full date on hover. */
export function MessageTime({ at, className }: { at: number; className?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <time
            dateTime={new Date(at).toISOString()}
            className={cn('text-[11.5px] text-muted-foreground tabular-nums', className)}
          />
        }
      >
        {TIME.format(at)}
      </TooltipTrigger>
      <TooltipContent>{when(at)}</TooltipContent>
    </Tooltip>
  )
}

export function CopyText({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <IconAction
      icon={copied ? Tick02Icon : Copy01Icon}
      label={copied ? 'Copied' : label}
      className="-my-1 size-6"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), COPIED_MS)
          return undefined
        })
      }}
    />
  )
}
