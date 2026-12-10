import type { DiffLine, FileChange, ThreadId } from '@ferro/protocol'
import { Cancel01Icon, Comment01Icon, File01Icon, UserIcon } from '@hugeicons/core-free-icons'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import type { ThemedToken } from 'shiki/core'

import { Icon, IconAction } from '@/components/icon'
import { CodeTokens } from '@/features/code/code-tokens'
import { useHighlight } from '@/features/code/use-highlight'
import { cn } from '@/lib/utils'

import { addComment, type LineComment, removeComment } from './comments'

const STATUS_LABELS = {
  added: 'New file',
  modified: null,
  deleted: 'Deleted',
  renamed: 'Renamed',
} as const

const SIGNS = { added: '+', removed: '−', context: ' ' } as const

interface DiffViewProps {
  thread: ThreadId
  file: FileChange
  comments: readonly LineComment[]
}

/** One file's diff, where any line can take a comment for the agent. */
export function DiffView({ thread, file, comments }: DiffViewProps) {
  const [drafting, setDrafting] = useState<string | null>(null)
  const status = STATUS_LABELS[file.status]
  const { before, after, tokensAt } = sides(file)
  const oldTokens = useHighlight(before, file.oldPath ?? file.path)
  const newTokens = useHighlight(after, file.path)

  return (
    <section
      aria-label={file.path}
      className="overflow-hidden rounded-lg bg-background font-mono text-[12px] leading-5 tracking-normal"
    >
      <header className="flex items-center gap-2 bg-raised px-2.5 py-1.5 font-sans text-[12px] text-muted-foreground">
        <Icon icon={File01Icon} />
        <span className="truncate font-mono text-subtle-foreground">
          {file.oldPath ? `${file.oldPath} → ${file.path}` : file.path}
        </span>
        {status && <span className="ml-auto flex-none">{status}</span>}
      </header>
      {file.binary && <Note>This is a binary file, so there are no lines to show.</Note>}
      {!file.binary && file.hunks.length === 0 && <Note>Only the file's mode changed.</Note>}
      {file.hunks.map((hunk, index) => (
        // Hunks have no identity of their own, and their order is fixed.
        // oxlint-disable-next-line react/no-array-index-key
        <div key={index}>
          {(index > 0 || hunk.section !== '') && (
            <div className="truncate bg-raised/50 px-2.5 py-0.5 text-muted-foreground">
              {hunk.section || '⋯'}
            </div>
          )}
          {hunk.lines.map((line) => {
            const key = lineKey(line)
            const side = line.new === null ? 'old' : 'new'
            const number = line.new ?? line.old ?? 0
            const here = comments.filter(
              (comment) => comment.side === side && comment.line === number,
            )
            return (
              <div key={key}>
                <Row
                  line={line}
                  tokens={tokensAt(line, oldTokens, newTokens)}
                  onComment={() => setDrafting(key)}
                />
                {here.map((comment) => (
                  <Comment
                    key={comment.id}
                    comment={comment}
                    onRemove={() => removeComment(thread, comment.id)}
                  />
                ))}
                {drafting === key && (
                  <CommentForm
                    onCancel={() => setDrafting(null)}
                    onSave={(text) => {
                      addComment(thread, {
                        path: file.path,
                        line: number,
                        side,
                        code: line.text,
                        text,
                      })
                      setDrafting(null)
                    }}
                  />
                )}
              </div>
            )
          })}
        </div>
      ))}
      {file.truncated && <Note>The rest of this diff is too long to show here.</Note>}
    </section>
  )
}

/**
 * The file before and after, as far as the diff shows it, so each side highlights with the lines
 * around it; and a way back from a diff line to its tokens.
 */
function sides(file: FileChange) {
  const beforeLines: string[] = []
  const afterLines: string[] = []
  const at = new Map<DiffLine, number>()
  for (const hunk of file.hunks) {
    for (const line of hunk.lines) {
      if (line.kind === 'removed') {
        at.set(line, beforeLines.push(line.text) - 1)
      } else {
        if (line.kind === 'context') beforeLines.push(line.text)
        at.set(line, afterLines.push(line.text) - 1)
      }
    }
  }
  const tokensAt = (
    line: DiffLine,
    before: ThemedToken[][] | undefined,
    after: ThemedToken[][] | undefined,
  ) => {
    const index = at.get(line)
    if (index === undefined) return undefined
    return (line.kind === 'removed' ? before : after)?.[index]
  }
  return { before: beforeLines.join('\n'), after: afterLines.join('\n'), tokensAt }
}

function lineKey(line: DiffLine): string {
  return `${line.old ?? ''}:${line.new ?? ''}`
}

function Row({
  line,
  tokens,
  onComment,
}: {
  line: DiffLine
  tokens: ThemedToken[] | undefined
  onComment: () => void
}) {
  return (
    <div
      className={cn(
        'group grid grid-cols-[40px_14px_1fr] pr-2.5',
        line.kind === 'added' && 'bg-primary/7',
        line.kind === 'removed' && 'bg-destructive/7',
      )}
    >
      <span className="relative pr-2 text-right text-muted-foreground/70 select-none">
        {line.new ?? line.old}
        <button
          type="button"
          aria-label="Comment on this line"
          onClick={onComment}
          className="absolute inset-y-0 left-0.5 my-auto hidden size-4.5 place-items-center rounded bg-primary text-primary-foreground outline-none group-hover:grid focus-visible:grid"
        >
          <Icon icon={Comment01Icon} size="sm" />
        </button>
      </span>
      <span
        className={cn(
          'select-none',
          line.kind === 'added' && 'text-primary',
          line.kind === 'removed' && 'text-destructive',
        )}
      >
        {SIGNS[line.kind]}
      </span>
      <span className="break-all whitespace-pre-wrap select-text">
        <CodeTokens tokens={tokens} text={line.text} />
      </span>
    </div>
  )
}

function Comment({ comment, onRemove }: { comment: LineComment; onRemove: () => void }) {
  return (
    <div className="group/comment my-1 mr-2.5 ml-13.5 rounded-lg bg-raised px-2.5 py-2 font-sans text-[12.5px] leading-normal whitespace-pre-wrap">
      <div className="mb-0.5 flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
        <Icon icon={UserIcon} />
        You · waiting to send
        <IconAction
          icon={Cancel01Icon}
          label="Remove comment"
          onClick={onRemove}
          className="ml-auto opacity-0 group-hover/comment:opacity-100 focus-visible:opacity-100"
        />
      </div>
      {comment.text}
    </div>
  )
}

function CommentForm({
  onSave,
  onCancel,
}: {
  onSave: (text: string) => void
  onCancel: () => void
}) {
  const [text, setText] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => input.current?.focus(), [])
  const save = () => {
    if (text.trim() !== '') onSave(text.trim())
  }
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Escape') onCancel()
    if (event.key === 'Enter' && event.metaKey) save()
  }

  return (
    <div className="my-1 mr-2.5 ml-13.5 rounded-lg bg-raised p-2 font-sans text-[12.5px]">
      <textarea
        ref={input}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        aria-label="Comment"
        placeholder="What should change here?"
        className="h-16 w-full resize-none bg-transparent leading-normal outline-none placeholder:text-muted-foreground"
      />
      <div className="flex justify-end gap-1.5">
        <button
          type="button"
          onClick={onCancel}
          className="h-7 rounded-md px-2.5 text-subtle-foreground outline-none hover:bg-hover hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
        >
          Cancel
        </button>
        {text.trim() !== '' && (
          <button
            type="button"
            onClick={save}
            className="h-7 rounded-md bg-primary px-2.5 font-medium text-primary-foreground outline-none hover:bg-primary-hover focus-visible:ring-1 focus-visible:ring-ring"
          >
            Add comment
          </button>
        )}
      </div>
    </div>
  )
}

function Note({ children }: { children: string }) {
  return <p className="px-2.5 py-2 font-sans text-muted-foreground">{children}</p>
}
