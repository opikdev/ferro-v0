import type { ChangeScope, FileChange, Thread } from '@ferro/protocol'
import { Comment01Icon, GitCompareIcon } from '@hugeicons/core-free-icons'
import { type ReactNode, type RefObject, useEffect, useEffectEvent, useRef, useState } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import { Kbd } from '@/components/ui/kbd'
import { Skeleton } from '@/components/ui/skeleton'
import { useWorktreeVersion } from '@/features/files/use-worktree-version'
import { sendTurn, useThreads } from '@/features/threads/store'

import { ChangesHeader } from './changes-header'
import {
  clearComments,
  isReference,
  setReviewed,
  useComments,
  useReview,
  withComments,
} from './comments'
import { DiffList, type DiffListHandle } from './diff-list'
import type { ReviewState } from './file-header'
import { FileList } from './file-list'
import { fingerprint, hasLines, isGenerated, isTest, startsFolded } from './patches'
import { revertChange } from './revert'
import { type ChangesPlace, type ScopeName, setChangesPlace, useChangesPlace } from './selection'
import { scopeKey, toScope, useChanges } from './use-changes'
import { setViewPrefs, useViewPrefs } from './view-prefs'

/** At this width the file list sits beside the diff; narrower, it opens from the header. */
const SIDE_LIST_MIN_WIDTH = 720
/** Below this width two columns of code can't be read. */
const SPLIT_MIN_WIDTH = 640
/** A read this quick shows no placeholder, so a fast switch doesn't flash one. */
const QUIET_MS = 200
const NO_REVIEWS: ReadonlyMap<string, ReviewState> = new Map()

const NOTHING: Record<ScopeName, string> = {
  turn: 'This turn changed no files.',
  uncommitted: 'Everything is committed.',
  branch: 'The branch has no changes yet.',
  commits: 'These commits changed no files.',
}

/** A Changes card's body: the thread's diff, every file in one scroll, reviewed and commented. */
export function ChangesView({ thread }: { thread: Thread }) {
  const transcript = useThreads((state) => state.transcripts[thread.id])
  const lastTurn = transcript?.turns.at(-1)
  const place = useChangesPlace(thread.id)
  const [refreshes, setRefreshes] = useState(0)
  const version = useWorktreeVersion(thread) + refreshes
  const scope = toScope(place, lastTurn?.id)
  const hideWhitespace = useViewPrefs((prefs) => prefs.hideWhitespace)
  const changes = useChanges(thread.id, place, lastTurn?.id, version, hideWhitespace)
  const root = useRef<HTMLDivElement>(null)
  const width = useWidth(root)

  const setScope = (next: ScopeName) =>
    setChangesPlace(thread.id, { scope: next, commits: next === 'commits' ? place.commits : null })

  return (
    <div ref={root} role="tabpanel" className="flex min-h-0 flex-1 flex-col">
      {scope === null ? (
        <>
          <ChangesHeader
            thread={thread}
            place={place}
            onScope={setScope}
            onCommits={(commits) => setChangesPlace(thread.id, { scope: 'commits', commits })}
            files={[]}
            hidden={0}
            reviews={NO_REVIEWS}
            current={null}
            onPick={() => {}}
            listInHeader={false}
            canSplit={false}
            anyOpen={false}
            onFoldAll={() => {}}
            onMarkAllViewed={undefined}
          />
          <Quiet
            title="No turns yet"
            hint="What the agent changes in a turn shows here once it starts."
          />
        </>
      ) : (
        <ScopeView
          // Folds and the file in view belong to one view of the changes.
          key={scopeKey(scope)}
          thread={thread}
          place={place}
          scope={scope}
          changes={changes}
          width={width}
          running={lastTurn?.status === 'running'}
          onScope={setScope}
          onRefresh={() => setRefreshes((count) => count + 1)}
        />
      )}
    </div>
  )
}

interface ScopeViewProps {
  thread: Thread
  place: ChangesPlace
  scope: ChangeScope
  changes: ReturnType<typeof useChanges>
  width: number
  running: boolean
  onScope: (scope: ScopeName) => void
  onRefresh: () => void
}

function ScopeView({
  thread,
  place,
  scope,
  changes,
  width,
  running,
  onScope,
  onRefresh,
}: ScopeViewProps) {
  const prefs = useViewPrefs()
  const waiting = useComments(thread.id)
  // Code picked in Files goes with the message too, but isn't a note on the diff.
  const comments = waiting.filter((comment) => !isReference(comment))
  const marks = useReview((state) => state.reviewed[thread.id])
  const [folds, setFolds] = useState<ReadonlyMap<string, boolean>>(new Map())
  const [current, setCurrent] = useState<string | null>(null)
  const list = useRef<DiffListHandle>(null)
  const body = useRef<HTMLDivElement>(null)
  const key = scopeKey(scope)

  const all = changes.state === 'ready' ? changes.value : []
  const files = all.filter(
    (file) =>
      !(prefs.hideTests && isTest(file.path)) && !(prefs.hideGenerated && isGenerated(file.path)),
  )
  const reviews: ReadonlyMap<string, ReviewState> = new Map(
    files.map((file) => [file.path, reviewState(file, marks?.[`${key}:${file.path}`])]),
  )
  const folded = (file: FileChange) =>
    !hasLines(file) ||
    (folds.get(file.path) ?? (reviews.get(file.path) === 'viewed' || startsFolded(file)))
  const shownPath = current ?? files[0]?.path ?? null
  const canSplit = width >= SPLIT_MIN_WIDTH
  const sideList = width >= SIDE_LIST_MIN_WIDTH && files.length > 1
  // Only uncommitted lines can go back, and not while the agent may be writing them. With
  // whitespace hidden, the lines shown aren't the ones a revert would put back.
  const revertable = scope.type === 'uncommitted' && !running && !prefs.hideWhitespace
  const unviewed = files.filter((file) => reviews.get(file.path) !== 'viewed')

  const setFold = (path: string, fold: boolean | null) =>
    setFolds((before) => {
      const next = new Map(before)
      if (fold === null) next.delete(path)
      else next.set(path, fold)
      return next
    })

  const show = (path: string) => {
    const file = files.find((each) => each.path === path)
    if (file && folded(file) && hasLines(file)) setFold(path, false)
    setCurrent(path)
    list.current?.showFile(path)
  }

  const setViewed = (path: string, viewed: boolean) => {
    const file = files.find((each) => each.path === path)
    if (!file) return
    setReviewed(thread.id, `${key}:${path}`, viewed ? fingerprint(file) : null)
    setFold(path, null)
    if (!viewed || !prefs.nextAfterViewed) return
    const at = files.indexOf(file)
    const next = [...files.slice(at + 1), ...files.slice(0, at)].find(
      (each) => reviews.get(each.path) !== 'viewed',
    )
    if (next) requestAnimationFrame(() => list.current?.showFile(next.path))
  }

  // A file asked for from elsewhere, such as Files' "Show diff", comes into view once loaded.
  const reveal = place.reveal
  const ready = changes.state === 'ready'
  useEffect(() => {
    if (reveal === null || !ready) return
    const frame = requestAnimationFrame(() => {
      setChangesPlace(thread.id, { reveal: null })
      setFolds((before) => new Map(before).set(reveal, false))
      setCurrent(reveal)
      list.current?.showFile(reveal)
    })
    return () => cancelAnimationFrame(frame)
  }, [reveal, ready, thread.id, list])

  const sendComments = async () => {
    if (running || comments.length === 0) return
    if (await sendTurn(thread.id, withComments('', waiting))) clearComments(thread.id)
  }

  const onKey = (pressed: string): boolean => {
    const at = files.findIndex((file) => file.path === shownPath)
    const step = (by: 1 | -1) => {
      const next = files[at + by]
      if (next) show(next.path)
    }
    switch (pressed) {
      case 'j':
        step(1)
        return true
      case 'k':
        step(-1)
        return true
      case ']':
        list.current?.stepHunk(1)
        return true
      case '[':
        list.current?.stepHunk(-1)
        return true
      case 'v':
        if (shownPath) setViewed(shownPath, reviews.get(shownPath) !== 'viewed')
        return shownPath !== null
      case 'c':
        return list.current?.commentOnSelection() ?? false
      case 'u':
        if (canSplit) setViewPrefs({ diffStyle: prefs.diffStyle === 'split' ? 'unified' : 'split' })
        return canSplit
      default:
        return false
    }
  }

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.target && isTyping(event.target)) return
    if (event.key === 'Enter' && event.metaKey && event.shiftKey) {
      event.preventDefault()
      void sendComments()
      return
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return
    if (onKey(event.key)) event.preventDefault()
  })
  // Listened for here rather than in JSX: the keys belong to the whole card, not one control.
  useEffect(() => {
    const element = body.current
    if (!element) return
    const listener = (event: KeyboardEvent) => onKeyDown(event)
    element.addEventListener('keydown', listener)
    return () => element.removeEventListener('keydown', listener)
  }, [])

  return (
    // The card takes focus on a click anywhere in it, so its keys work after one.
    <div ref={body} tabIndex={-1} className="flex min-h-0 flex-1 flex-col outline-none">
      <ChangesHeader
        thread={thread}
        place={place}
        onScope={onScope}
        onCommits={(commits) => setChangesPlace(thread.id, { scope: 'commits', commits })}
        files={files}
        hidden={all.length - files.length}
        reviews={reviews}
        current={shownPath}
        onPick={show}
        listInHeader={!sideList}
        canSplit={canSplit}
        anyOpen={files.some((file) => !folded(file))}
        onFoldAll={(fold) => setFolds(new Map(files.map((file) => [file.path, fold])))}
        onMarkAllViewed={
          unviewed.length > 1
            ? () => {
                for (const file of unviewed)
                  setReviewed(thread.id, `${key}:${file.path}`, fingerprint(file))
                setFolds(new Map())
              }
            : undefined
        }
      />
      {changes.state === 'loading' && <Loading />}
      {changes.state === 'failed' && (
        <Quiet title="Couldn't read the changes" hint={changes.message}>
          <Button variant="secondary" onClick={onRefresh}>
            Try again
          </Button>
        </Quiet>
      )}
      {changes.state === 'ready' && all.length === 0 && (
        <Quiet title="No changes" hint={NOTHING[place.scope]}>
          {place.scope !== 'uncommitted' && (
            <Button variant="secondary" onClick={() => onScope('uncommitted')}>
              Show uncommitted
            </Button>
          )}
        </Quiet>
      )}
      {changes.state === 'ready' && all.length > 0 && files.length === 0 && (
        <Quiet
          title="Every file is hidden"
          hint="Tests or generated files are hidden; show them again from the ⋯ menu."
        />
      )}
      {files.length > 0 && (
        <div className="mx-1.5 mb-1.5 flex min-h-0 flex-1 gap-1.5">
          {sideList && (
            <FileList
              files={files}
              reviews={reviews}
              current={shownPath}
              onPick={show}
              className="-ml-1.5 w-55 flex-none"
            />
          )}
          <div className="min-w-0 flex-1 overflow-hidden rounded-lg bg-card">
            <DiffList
              handle={list}
              thread={thread}
              scope={scope}
              files={files}
              reviews={reviews}
              comments={comments}
              folded={folded}
              diffStyle={canSplit ? prefs.diffStyle : 'unified'}
              revertable={revertable}
              onFold={setFold}
              onViewed={setViewed}
              onRevert={(path, hunk) => void revertChange(thread.id, path, hunk, onRefresh)}
              onCurrent={setCurrent}
            />
          </div>
        </div>
      )}
      {comments.length > 0 && (
        <div className="flex flex-none items-center justify-end gap-2 border-t border-border px-3.5 py-2">
          {running ? (
            <span className="text-[12px] text-muted-foreground">
              {comments.length === 1 ? 'Your comment goes' : 'Your comments go'} with your next
              message.
            </span>
          ) : (
            <Button onClick={() => void sendComments()}>
              <Icon icon={Comment01Icon} />
              Send {comments.length === 1 ? '1 comment' : `${comments.length} comments`}
              <Kbd>⌘⇧↵</Kbd>
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

/** A file viewed in one view of the changes isn't viewed in another. */
function reviewState(file: FileChange, marked: string | undefined): ReviewState {
  if (marked === undefined) return 'unviewed'
  return marked === fingerprint(file) ? 'viewed' : 'changedSince'
}

function isTyping(target: EventTarget): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  )
}

function useWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return width
}

/** Placeholder rows, shown only when the read takes long enough to notice. */
function Loading() {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), QUIET_MS)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div aria-busy className="flex flex-col gap-1 px-1.5">
      <span className="sr-only">Reading the changes…</span>
      {shown && [0, 1, 2].map((row) => <Skeleton key={row} className="h-7 opacity-40" />)}
    </div>
  )
}

function Quiet({ title, hint, children }: { title: string; hint: string; children?: ReactNode }) {
  return (
    <Empty className="text-wrap">
      <EmptyHeader className="max-w-72">
        <EmptyMedia className="text-muted-foreground">
          <Icon icon={GitCompareIcon} />
        </EmptyMedia>
        <EmptyTitle className="text-subtle-foreground">{title}</EmptyTitle>
        <EmptyDescription className="text-[13px]">{hint}</EmptyDescription>
      </EmptyHeader>
      {children && <EmptyContent className="mt-0">{children}</EmptyContent>}
    </Empty>
  )
}
