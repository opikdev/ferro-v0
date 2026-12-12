import type { ChangeScope, FileChange, Thread } from '@ferro/protocol'
import { ArrowTurnBackwardIcon } from '@hugeicons/core-free-icons'
import type {
  CodeViewDiffItem,
  CodeViewItem,
  DiffLineAnnotation,
  FileDiffMetadata,
  SelectedLineRange,
} from '@pierre/diffs'
import type { CodeViewHandle } from '@pierre/diffs/react'
import { type Ref, useImperativeHandle, useRef, useState } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { revealFile } from '@/features/files/store'

import { CommentCard, CommentForm } from './comment-card'
import { addComment, isFileComment, type LineComment } from './comments'
import { DiffSurface, HEADER_HEIGHT } from './diff-surface'
import { FileHeader, type ReviewState } from './file-header'
import {
  fingerprint,
  hunkAt,
  hunkStarts,
  lastLine,
  rangeText,
  toAnnotationSide,
  toFileDiff,
  toSide,
} from './patches'

/** What can show under a line: comments, the one being written, a hunk's actions, a cut note. */
type Note =
  | { kind: 'comment'; comment: LineComment }
  | { kind: 'draft'; range: SelectedLineRange }
  | { kind: 'hunk'; index: number }
  | { kind: 'truncated' }

type Notes = Note[]
type Viewer = CodeViewHandle<Notes, undefined>

interface Draft {
  path: string
  range: SelectedLineRange
}

/** What the card's keys and file list do to the diff. */
export interface DiffListHandle {
  showFile: (path: string) => void
  /** Moves `step` hunks on from the one in view, across files. */
  stepHunk: (step: 1 | -1) => void
  /** Starts a comment on the picked lines; false when none are picked. */
  commentOnSelection: () => boolean
}

interface DiffListProps {
  thread: Thread
  scope: ChangeScope
  files: readonly FileChange[]
  reviews: ReadonlyMap<string, ReviewState>
  comments: readonly LineComment[]
  folded: (file: FileChange) => boolean
  diffStyle: 'unified' | 'split'
  /** Whether uncommitted lines can be put back now: the agent isn't working. */
  revertable: boolean
  onFold: (path: string, folded: boolean) => void
  onViewed: (path: string, viewed: boolean) => void
  onRevert: (path: string, hunk: number | null) => void
  /** The file at the top of the view, as it scrolls. */
  onCurrent: (path: string) => void
  handle: Ref<DiffListHandle>
}

/** Every changed file's diff in one scroll, each under a sticky header. */
export function DiffList({
  thread,
  scope,
  files,
  reviews,
  comments,
  folded,
  diffStyle,
  revertable,
  onFold,
  onViewed,
  onRevert,
  onCurrent,
  handle,
}: DiffListProps) {
  const viewer = useRef<Viewer>(null)
  // A cache across renders: parsing a big patch again on every hover would be slow.
  const [parsed] = useState(() => new Map<string, FileDiffMetadata>())
  const [draft, setDraft] = useState<Draft | null>(null)
  const [selection, setSelection] = useState<{ id: string; range: SelectedLineRange } | null>(null)
  const [hovered, setHovered] = useState<{ path: string; hunk: number } | null>(null)
  const spying = useRef(0)

  const diffOf = (file: FileChange): FileDiffMetadata => {
    const key = `${file.path}:${fingerprint(file)}`
    let diff = parsed.get(key)
    if (!diff) {
      diff = toFileDiff(file)
      parsed.set(key, diff)
    }
    return diff
  }
  const byPath = new Map(files.map((file) => [file.path, file]))

  const items: CodeViewDiffItem<Notes>[] = files.map((file) => {
    const diff = diffOf(file)
    const isFolded = folded(file)
    const notes: { side: 'old' | 'new'; line: number; note: Note }[] = []
    for (const comment of comments) {
      if (comment.path !== file.path || comment.line === undefined) continue
      notes.push({
        side: comment.side,
        line: comment.endLine ?? comment.line,
        note: { kind: 'comment', comment },
      })
    }
    if (draft?.path === file.path) {
      const { range } = draft
      notes.push({
        side: toSide(range.endSide ?? range.side),
        line: range.end,
        note: { kind: 'draft', range },
      })
    }
    if (revertable) {
      hunkStarts(diff).forEach((start, index) =>
        notes.push({ ...start, note: { kind: 'hunk', index } }),
      )
    }
    const last = lastLine(diff)
    if (file.truncated && last) notes.push({ ...last, note: { kind: 'truncated' } })
    const annotations = group(notes)
    const revealed = hovered?.path === file.path ? hovered.hunk : -1
    return {
      id: file.path,
      type: 'diff',
      fileDiff: diff,
      annotations,
      collapsed: isFolded,
      version: hashOf(
        [
          fingerprint(file),
          isFolded,
          reviews.get(file.path),
          revealed,
          revertable,
          ...comments
            .filter((comment) => comment.path === file.path && isFileComment(comment))
            .map((comment) => `${comment.id}:${comment.text}`),
          ...annotations.flatMap((each) =>
            each.metadata.map((note) =>
              note.kind === 'comment' ? `${note.comment.id}:${note.comment.text}` : note.kind,
            ),
          ),
        ].join('|'),
      ),
    }
  })

  const startDraft = (path: string, range: SelectedLineRange) => {
    setSelection(null)
    setDraft({ path, range })
  }

  const saveDraft = (text: string) => {
    if (!draft) return
    const file = byPath.get(draft.path)
    if (!file) return
    const { range } = draft
    const side = toSide(range.endSide ?? range.side)
    const from = Math.min(range.start, range.end)
    const to = Math.max(range.start, range.end)
    addComment(thread.id, {
      path: file.path,
      line: from,
      ...(to !== from && { endLine: to }),
      side,
      code: rangeText(diffOf(file), side, from, to),
      text,
    })
    setDraft(null)
    setSelection(null)
  }

  const currentAnchor = () => viewer.current?.captureScrollAnchor()

  useImperativeHandle(handle, () => ({
    showFile: (path) =>
      viewer.current?.scrollTo({ type: 'item', id: path, align: 'start', behavior: 'smooth' }),
    stepHunk: (step) => {
      const stops = files.flatMap((file) =>
        folded(file)
          ? []
          : hunkStarts(diffOf(file)).map((start) => ({
              path: file.path,
              side: start.side,
              line: start.line,
            })),
      )
      if (stops.length === 0) return
      const anchor = currentAnchor()
      const fileIndex = (path: string) => files.findIndex((file) => file.path === path)
      const here =
        anchor && anchor.type !== 'position'
          ? { file: fileIndex(anchor.id), line: anchor.type === 'line' ? anchor.lineNumber : 0 }
          : { file: -1, line: 0 }
      const isAfter = (stop: (typeof stops)[number]) => {
        const at = fileIndex(stop.path)
        return at > here.file || (at === here.file && stop.line > here.line + 1)
      }
      const next =
        step === 1
          ? stops.find(isAfter)
          : stops.findLast((stop) => {
              const at = fileIndex(stop.path)
              return at < here.file || (at === here.file && stop.line < here.line)
            })
      if (!next) return
      viewer.current?.scrollTo({
        type: 'line',
        id: next.path,
        lineNumber: next.line,
        side: toAnnotationSide(next.side),
        align: 'start',
        offset: HEADER_HEIGHT * 2,
        behavior: 'smooth',
      })
    },
    commentOnSelection: () => {
      if (!selection) return false
      startDraft(selection.id, selection.range)
      return true
    },
  }))

  const renderNote = (note: Note, file: FileChange) => {
    switch (note.kind) {
      case 'comment':
        return <CommentCard key={note.comment.id} thread={thread.id} comment={note.comment} />
      case 'draft':
        return (
          <CommentForm
            key="draft"
            onSave={saveDraft}
            onCancel={() => {
              setDraft(null)
              setSelection(null)
            }}
          />
        )
      case 'hunk':
        return (
          <HunkActions
            key={`hunk-${note.index}`}
            revealed={hovered?.path === file.path && hovered.hunk === note.index}
            onRevert={() => onRevert(file.path, note.index)}
          />
        )
      case 'truncated':
        return (
          <p
            key="truncated"
            className="flex items-center gap-2 px-3 py-2 font-sans text-[12.5px] tracking-normal text-muted-foreground"
          >
            The rest of this diff is too long to show here.
            {file.status !== 'deleted' && (
              <Button variant="ghost" size="pick" onClick={() => revealFile(thread.id, file.path)}>
                Open in Files
              </Button>
            )}
          </p>
        )
    }
  }

  const fileOf = (item: CodeViewItem<Notes>) => byPath.get(item.id)

  return (
    <DiffSurface<Notes>
      viewerRef={viewer}
      className="h-full min-h-0 overflow-auto"
      items={items}
      selectedLines={selection}
      onSelectedLinesChange={setSelection}
      onScroll={() => {
        cancelAnimationFrame(spying.current)
        spying.current = requestAnimationFrame(() => {
          const anchor = currentAnchor()
          if (anchor && anchor.type !== 'position') onCurrent(anchor.id)
        })
      }}
      options={{
        diffStyle,
        overflow: diffStyle === 'split' ? 'scroll' : 'wrap',
        lineDiffType: 'word-alt',
        hunkSeparators: 'line-info',
        enableGutterUtility: draft === null,
        enableLineSelection: draft === null,
        onGutterUtilityClick: (range, context) => {
          if (range) startDraft(context.item.id, range)
        },
        onLineEnter: (line, context) => {
          if (!revertable || context.item.type !== 'diff' || !('annotationSide' in line)) return
          const hunk = hunkAt(context.item.fileDiff, toSide(line.annotationSide), line.lineNumber)
          const path = context.item.id
          if (hunk === undefined) return
          setHovered((current) =>
            current?.path === path && current.hunk === hunk ? current : { path, hunk },
          )
        },
        loadDiffFiles: async (fileDiff) => {
          const sides = await window.ferro.request('changes.sides', {
            thread: thread.id,
            scope,
            path: fileDiff.name,
            oldPath: fileDiff.prevName ?? null,
          })
          const newFile = { name: fileDiff.name, contents: sides.new ?? '' }
          if (sides.old === null) return { oldFile: null, newFile }
          return {
            oldFile: { name: fileDiff.prevName ?? fileDiff.name, contents: sides.old },
            newFile,
          }
        },
      }}
      renderCustomHeader={(item) => {
        const file = fileOf(item)
        if (!file) return null
        return (
          <FileHeader
            thread={thread}
            file={file}
            folded={folded(file)}
            review={reviews.get(file.path) ?? 'unviewed'}
            onFold={(next) => onFold(file.path, next)}
            onViewed={(viewed) => onViewed(file.path, viewed)}
            onRevert={revertable ? () => onRevert(file.path, null) : undefined}
            comments={comments.filter(
              (comment) => comment.path === file.path && isFileComment(comment),
            )}
          />
        )
      }}
      renderAnnotation={(...args) => {
        const [annotation, , item] = args
        const file = fileOf(item)
        if (!file) return null
        return <>{annotation.metadata.map((note) => renderNote(note, file))}</>
      }}
    />
  )
}

/** Gathers what shows under each line, so one line carries all of it in order. */
function group(
  notes: { side: 'old' | 'new'; line: number; note: Note }[],
): DiffLineAnnotation<Notes>[] {
  const byLine = new Map<string, DiffLineAnnotation<Notes>>()
  for (const { side, line, note } of notes) {
    const key = `${side}:${line}`
    let annotation = byLine.get(key)
    if (!annotation) {
      annotation = { side: toAnnotationSide(side), lineNumber: line, metadata: [] }
      byLine.set(key, annotation)
    }
    // A hunk's actions float over the line, so they go before the cards under it.
    if (note.kind === 'hunk') annotation.metadata.unshift(note)
    else annotation.metadata.push(note)
  }
  return [...byLine.values()]
}

function hashOf(text: string): number {
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193) >>> 0
  }
  return hash
}

/** A hunk's own actions, floating at the right of its first change while it is hovered. */
function HunkActions({ revealed, onRevert }: { revealed: boolean; onRevert: () => void }) {
  return (
    <div data-hunk-anchor className="relative h-0">
      <div
        className={`absolute -top-5.5 right-2 transition-opacity duration-(--duration-fast) ${revealed ? 'opacity-100' : 'opacity-0 focus-within:opacity-100'}`}
      >
        <Button
          variant="secondary"
          onClick={onRevert}
          className="h-5 gap-1 rounded-full px-2 font-sans text-[11.5px] font-normal tracking-normal shadow-sm"
        >
          <Icon icon={ArrowTurnBackwardIcon} size="xs" />
          Revert
        </Button>
      </div>
    </div>
  )
}
