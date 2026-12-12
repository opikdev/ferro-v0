import type { FileChange, Thread } from '@ferro/protocol'
import {
  ArrowDown01Icon,
  ArrowRight01Icon,
  CheckmarkSquare02Icon,
  Comment01Icon,
  MoreHorizontalIcon,
  SquareIcon,
} from '@hugeicons/core-free-icons'
import { useState } from 'react'

import { Icon } from '@/components/icon'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Toggle } from '@/components/ui/toggle'
import { FileIcon } from '@/features/files/file-icon'
import { FileMenuItems, useCloseThen } from '@/features/files/file-menu-items'
import { revealFile } from '@/features/files/store'
import { cn } from '@/lib/utils'

import { CommentCard, CommentForm } from './comment-card'
import { addComment, type LineComment } from './comments'
import { fileNote, hasLines, isGenerated } from './patches'

export type ReviewState = 'unviewed' | 'viewed' | 'changedSince'

const STATUS = {
  added: 'New',
  modified: null,
  deleted: 'Deleted',
  renamed: 'Renamed',
} as const

interface FileHeaderProps {
  thread: Thread
  file: FileChange
  folded: boolean
  review: ReviewState
  onFold: (folded: boolean) => void
  onViewed: (viewed: boolean) => void
  /** Puts the file back as the last commit has it; absent where that can't apply. */
  onRevert: (() => void) | undefined
  /** The comments on the whole file. */
  comments: readonly LineComment[]
}

/** A file's sticky header in the diff: fold, path, what happened to it, viewed and its menu. */
export function FileHeader({
  thread,
  file,
  folded,
  review,
  onFold,
  onViewed,
  onRevert,
  comments,
}: FileHeaderProps) {
  const foldable = hasLines(file)
  const status = STATUS[file.status]
  const note = fileNote(file)
  const slash = file.path.lastIndexOf('/')
  const viewed = review === 'viewed'

  return (
    <div className="flex h-8 w-full min-w-0 items-center gap-1.5 pr-1.5 pl-1 font-sans text-[12.5px] tracking-normal">
      <Button
        variant="ghost"
        aria-expanded={foldable ? !folded : undefined}
        aria-label={foldable ? `${folded ? 'Show' : 'Fold'} ${file.path}` : undefined}
        disabled={!foldable}
        onClick={() => onFold(!folded)}
        className="h-7 min-w-0 flex-1 justify-start gap-1.5 px-1 text-left font-normal text-inherit hover:text-inherit disabled:opacity-100 disabled:hover:bg-transparent aria-expanded:text-inherit aria-expanded:not-hover:bg-transparent"
      >
        <span className="grid size-4 flex-none place-items-center text-faint">
          {foldable && <Icon icon={folded ? ArrowRight01Icon : ArrowDown01Icon} size="xs" />}
        </span>
        <FileIcon name={file.path.slice(slash + 1)} />
        <span className="min-w-0 truncate text-foreground" title={file.path}>
          {file.oldPath !== null && (
            <span className="text-muted-foreground">{file.oldPath} → </span>
          )}
          {slash >= 0 && (
            <span className="text-muted-foreground">{file.path.slice(0, slash + 1)}</span>
          )}
          {file.path.slice(slash + 1)}
        </span>
        {status && file.status !== 'modified' && (
          <Chip tone={file.status}>
            {file.status === 'renamed' && file.similarity !== null && file.similarity < 100
              ? `${status} ${file.similarity}%`
              : status}
          </Chip>
        )}
        {note && <Chip tone="note">{note}</Chip>}
        {isGenerated(file.path) && <Chip tone="note">Generated</Chip>}
        {review === 'changedSince' && (
          <span className="flex flex-none items-center gap-1 text-[11.5px] text-primary">
            <span className="size-1.5 rounded-full bg-primary" />
            Changed since you viewed it
          </span>
        )}
      </Button>
      {file.added + file.removed > 0 && (
        <span className="flex-none font-mono text-[11.5px] tracking-normal whitespace-nowrap">
          <span className="text-primary">+{file.added}</span>{' '}
          <span className="text-destructive">−{file.removed}</span>
        </span>
      )}
      <FileComments thread={thread} file={file} comments={comments} />
      <Toggle
        pressed={viewed}
        onPressedChange={onViewed}
        className="h-6.5 flex-none gap-1.5 px-1.5 text-[12px] font-medium text-subtle-foreground aria-pressed:bg-transparent aria-pressed:text-primary aria-pressed:hover:bg-hover"
      >
        <Icon icon={viewed ? CheckmarkSquare02Icon : SquareIcon} />
        Viewed
      </Toggle>
      <FileMenu thread={thread} file={file} onRevert={onRevert} />
    </div>
  )
}

const CHIP_TONES = {
  added: { tone: 'progress' },
  deleted: { tone: 'destructive' },
  renamed: { tone: 'info' },
  note: { variant: 'secondary', className: 'text-subtle-foreground' },
} as const

function Chip({ tone, children }: { tone: keyof typeof CHIP_TONES; children: string }) {
  const look = CHIP_TONES[tone]
  return (
    <Badge
      {...look}
      className={cn(
        'h-auto flex-none rounded-sm px-1.5 py-px text-[11px]',
        'className' in look && look.className,
      )}
    >
      {children}
    </Badge>
  )
}

function FileMenu({
  thread,
  file,
  onRevert,
}: {
  thread: Thread
  file: FileChange
  onRevert: (() => void) | undefined
}) {
  const [open, setOpen] = useState(false)
  const closing = useCloseThen(() => setOpen(false))
  return (
    <DropdownMenu
      open={open}
      onOpenChange={setOpen}
      onOpenChangeComplete={closing.onOpenChangeComplete}
    >
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon" aria-label={`${file.path} actions`} />}
      >
        <Icon icon={MoreHorizontalIcon} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {file.status !== 'deleted' && (
          <>
            <DropdownMenuItem onClick={() => closing.done(() => revealFile(thread.id, file.path))}>
              Open in Files
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        <FileMenuItems
          thread={thread}
          target={{ path: file.path, folder: false, status: file.status }}
          onDone={closing.done}
          inDiff
        />
        {onRevert && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={() => closing.done(onRevert)}>
              Revert file
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Comments on the whole file: a count in the header, written and read in a popover. */
function FileComments({
  thread,
  file,
  comments,
}: {
  thread: Thread
  file: FileChange
  comments: readonly LineComment[]
}) {
  const [open, setOpen] = useState(false)
  const [writing, setWriting] = useState(false)
  const show = (next: boolean) => {
    setOpen(next)
    setWriting(next && comments.length === 0)
  }

  return (
    <Popover open={open} onOpenChange={show}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            aria-label={
              comments.length === 0
                ? `Comment on ${file.path}`
                : `${comments.length} comment${comments.length === 1 ? '' : 's'} on ${file.path}`
            }
            className={cn(
              'h-6.5 flex-none gap-1 px-1.5 text-[12px] font-normal hover:text-foreground aria-expanded:text-foreground aria-expanded:not-hover:bg-transparent',
              comments.length === 0 ? 'text-faint' : 'text-foreground',
            )}
          />
        }
      >
        <Icon icon={Comment01Icon} />
        {comments.length > 0 && comments.length}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96 gap-0 p-1">
        {comments.map((comment) => (
          <CommentCard key={comment.id} thread={thread.id} comment={comment} className="mx-0" />
        ))}
        {writing ? (
          <CommentForm
            className="mx-0 max-w-none"
            onCancel={() => (comments.length === 0 ? show(false) : setWriting(false))}
            onSave={(text) => {
              addComment(thread.id, { path: file.path, side: 'new', code: '', text })
              setWriting(false)
              setOpen(false)
            }}
          />
        ) : (
          <Button variant="ghost" className="justify-start" onClick={() => setWriting(true)}>
            Comment on the whole file
          </Button>
        )}
      </PopoverContent>
    </Popover>
  )
}
