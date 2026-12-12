import type { AgentRequest, Attachment, SendMode, Thread } from '@ferro/protocol'
import { ArrowDown02Icon } from '@hugeicons/core-free-icons'
import {
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import { Icon } from '@/components/icon'
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScrollerScrollable,
} from '@/components/ui/message-scroller'
import { Skeleton } from '@/components/ui/skeleton'
import { CommentChips } from '@/features/changes/comment-chips'
import { clearComments, useComments, withComments } from '@/features/changes/comments'
import { useWorktreeVersion } from '@/features/files/use-worktree-version'
import { usePlaceCommand } from '@/features/layout/use-place-command'
import { LineWidget } from '@/features/line/line-widget'
import { AGENT_ROLE, PLANNER_ROLE } from '@/features/providers/names'
import { useProviders } from '@/features/providers/store'
import { ThreadModelPicker } from '@/features/providers/thread-model-picker'
import { showProject } from '@/features/settings/store'
import { GoalTasks } from '@/features/tasks/goal-tasks'

import { commandSuggest, useCommands } from './command-suggest'
import { Composer } from './composer'
import { recalled, threadDraft } from './drafts'
import { fileSuggest } from './file-suggest'
import { forkFrom } from './fork'
import { MessageNav } from './message-nav'
import { QueueBand } from './queue-band'
import { RequestDock } from './request-dock'
import { resend, rewindTo } from './rewind'
import { SearchFocus } from './search-focus'
import { SetupRow } from './setup-row'
import { interruptTurn, openThread, projectOf, sendTurn, useThreads } from './store'
import { ThreadFilesProvider, useThreadFiles } from './thread-files'
import { SearchBar, useThreadSearch } from './thread-search'
import { landmarks, type LineNote, type Transcript } from './transcript'
import { TranscriptView } from './transcript-view'

/** A sent message settles this far below the top, under a glimpse of what came before. */
const PREVIOUS_PEEK_PX = 40
/** How close to an edge still counts as at it. */
const EDGE_PX = 24
/** The skeleton waits this long, so a quick load never flashes it. */
const SKELETON_DELAY_MS = 150
const FADE_TOP = '24px'
const FADE_BOTTOM = '40px'
const NO_FADE = '0px'
/** What a stopped turn sends to pick up where it left off. */
const CONTINUE_PROMPT = 'Continue.'

/** A Thread card's body: the conversation, then what the user can do next. */
export function ThreadView({ thread }: { thread: Thread }) {
  const transcript = useThreads((state) => state.transcripts[thread.id])
  const project = useThreads((state) => projectOf(state.projects, thread.project))
  const requests = transcript ? waitingRequests(transcript) : []
  const waiting = requests[0]
  const turnRunning = transcript?.turns.at(-1)?.status === 'running'
  // Checks, review, shipping and merging run between turns, and stop the same way.
  const running = turnRunning || thread.state === 'running'
  const { line } = thread
  const merged = line?.stage === 'done' && transcript?.turns.at(-1)?.after.some(isMerge)
  const goal = thread.kind === 'goal'
  const agent = goal ? PLANNER_ROLE : AGENT_ROLE
  const comments = useComments(thread.id)
  const steers = useProviders(
    (state) =>
      turnRunning &&
      (state.providers?.find((each) => each.provider === thread.provider)?.capabilities.steer ??
        false),
  )
  const send = async (prompt: string, mode: SendMode, attachments: readonly Attachment[]) => {
    const sent = await sendTurn(thread.id, withComments(prompt, comments), mode, attachments)
    if (sent) clearComments(thread.id)
    return sent
  }

  const lastTurn = transcript?.turns.at(-1)
  const canContinue = lastTurn?.status === 'interrupted' && !running && !merged
  // Going back needs the thread still, with a worktree whose change hasn't left it.
  const shipped = line?.stage === 'merge' || line?.stage === 'done'
  // Outside git there are no snapshots to go back to.
  const plain = project?.defaultBranch === null
  const rewindable = !running && !goal && !shipped && !plain && thread.archivedAt === null
  // A fork copies finished turns, so the thread may still be working on a later one.
  const forkable = !goal && !plain && thread.archivedAt === null
  const origin = useThreads((state) =>
    transcript?.fork ? state.threads.find((each) => each.id === transcript.fork?.from) : undefined,
  )

  const history = useMemo(
    () =>
      recalled(
        (transcript?.turns ?? [])
          .filter((turn) => turn.source === 'user')
          .map((turn) => turn.prompt)
          .toReversed(),
      ),
    [transcript?.turns],
  )

  const panel = useRef<HTMLDivElement>(null)
  const worktreeVersion = useWorktreeVersion(thread)
  const search = useThreadSearch(transcript, thread.worktree.path)
  usePlaceCommand('find', panel, search.summon)

  return (
    <ThreadFilesProvider thread={thread} version={worktreeVersion}>
      <MessageScrollerProvider
        autoScroll
        scrollEdgeThreshold={EDGE_PX}
        scrollPreviousItemPeek={PREVIOUS_PEEK_PX}
      >
        <div ref={panel} role="tabpanel" className="flex min-h-0 flex-1 flex-col">
          <MessageScroller className="flex-1">
            <FadedViewport>
              {/* The composer's gap and width, so the thread and its composer share edges. */}
              <MessageScrollerContent className="mx-auto w-full max-w-198 px-4 pt-4 pb-6 select-text">
                {transcript ? (
                  <SearchFocus value={search.current?.holder ?? null}>
                    <TranscriptView
                      transcript={transcript}
                      agent={agent}
                      root={thread.worktree.path}
                      reviewSetup={() => showProject(thread.project)}
                      fork={forkable ? (turn) => void forkFrom(thread.id, turn.id) : null}
                      openOrigin={origin ? () => openThread(origin.id, 'beside') : null}
                      onContinue={canContinue ? () => void send(CONTINUE_PROMPT, 'now', []) : null}
                      rewind={
                        rewindable
                          ? {
                              rewind: (turn) => void rewindTo(thread.id, turn.id),
                              resend: (turn, prompt, attachments) =>
                                void resend(thread.id, turn.id, prompt, attachments),
                            }
                          : null
                      }
                    />
                  </SearchFocus>
                ) : (
                  <Loading />
                )}
                {transcript?.setup?.type === 'setupStarted' && running && (
                  <SetupRow
                    thread={thread.id}
                    command={transcript.setup.command}
                    startedAt={transcript.setup.at}
                  />
                )}
                {transcript?.turns.length === 0 && !running && !goal && (
                  <p className="mt-10 text-center text-muted-foreground">
                    Nothing here yet. Send the first message.
                  </p>
                )}
                {goal && <GoalTasks goal={thread} />}
              </MessageScrollerContent>
            </FadedViewport>
            {transcript && (
              <ScrollToLatest transcript={transcript} waiting={waiting !== undefined} />
            )}
            {transcript && (
              <MessageNav transcript={transcript} root={panel} running={turnRunning} />
            )}
            <SearchBar
              search={search}
              transcript={transcript}
              onClose={() =>
                panel.current?.querySelector<HTMLElement>('textarea[aria-label="Message"]')?.focus()
              }
            />
          </MessageScroller>
          <div className="flex-none px-4 pb-3.5">
            <div className="mx-auto max-w-190">
              {/* What runs and what waits share one tray on top of the composer. */}
              <div className="mx-2.5 divide-y divide-border rounded-t-xl bg-raised">
                {line && project && (
                  <LineWidget
                    thread={thread}
                    line={line}
                    base={thread.worktree.target}
                    agent={agent}
                    transcript={transcript}
                    waiting={waiting !== undefined}
                  />
                )}
                {!merged && waiting === undefined && (
                  <QueueBand thread={thread} running={running} steers={steers} />
                )}
              </div>
              {waiting && !merged && (
                <RequestDock
                  key={waiting.id}
                  thread={thread.id}
                  agent={agent}
                  request={waiting}
                  queued={requests.length}
                />
              )}
              {/* Stays mounted under the dock, so a half-written draft survives a question. */}
              {!merged && (
                <div hidden={waiting !== undefined}>
                  <ThreadComposer
                    key={thread.id}
                    thread={thread}
                    draft={threadDraft(thread.id)}
                    history={history}
                    placeholder={
                      turnRunning
                        ? `${agent} is working. Queue a message…`
                        : running
                          ? 'Ferro is working. Queue a message…'
                          : goal
                            ? 'Ask the Planner to change the plan…'
                            : 'Reply…'
                    }
                    controls={<ThreadModelPicker thread={thread} />}
                    running={running}
                    steers={steers}
                    context={transcript?.context ?? null}
                    onSend={send}
                    attachments={
                      comments.length > 0 && <CommentChips thread={thread.id} comments={comments} />
                    }
                    onStop={() => interruptTurn(thread.id)}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      </MessageScrollerProvider>
    </ThreadFilesProvider>
  )
}

/** The viewport, its edges fading only where there is more to scroll to. */
function FadedViewport({ children }: { children: ReactNode }) {
  const { start, end } = useMessageScrollerScrollable()
  const fades: CSSProperties & Record<'--fade-top' | '--fade-bottom', string> = {
    '--fade-top': start ? FADE_TOP : NO_FADE,
    '--fade-bottom': end ? FADE_BOTTOM : NO_FADE,
  }
  return (
    <MessageScrollerViewport aria-label="Conversation" className="scroll-fade-edges" style={fades}>
      {children}
    </MessageScrollerViewport>
  )
}

/** Back to the latest, saying what arrived since the user scrolled away from it. */
function ScrollToLatest({ transcript, waiting }: { transcript: Transcript; waiting: boolean }) {
  const { end } = useMessageScrollerScrollable()
  const count = landmarks(transcript)
  const [seen, setSeen] = useState(count)
  // At the end everything is read; the count starts again from here when the user scrolls up.
  if (!end && seen !== count) setSeen(count)
  const unread = Math.max(0, count - seen)
  const label = waiting ? 'Waiting for you' : unread > 0 ? `${unread} new` : null
  return (
    <MessageScrollerButton
      aria-label={label ? `Scroll to latest, ${label}` : 'Scroll to latest'}
      className={label ? 'h-7 w-auto gap-1.5 rounded-full px-3 text-[12px]' : 'size-8 rounded-full'}
    >
      <Icon icon={ArrowDown02Icon} className={waiting ? 'text-attention' : ''} />
      {label && <span className={waiting ? 'text-attention' : ''}>{label}</span>}
    </MessageScrollerButton>
  )
}

/** While the log loads: the shape of a conversation, after a beat so a quick load shows nothing. */
function Loading() {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SKELETON_DELAY_MS)
    return () => clearTimeout(timer)
  }, [])
  if (!shown) return null
  return (
    <div
      aria-busy="true"
      aria-label="Loading the conversation"
      className="mt-4 flex flex-col gap-3"
    >
      <Skeleton className="ml-auto h-9 w-2/5 rounded-3xl" />
      <Skeleton className="h-4 w-[85%]" />
      <Skeleton className="h-4 w-3/5" />
    </div>
  )
}

function isMerge(note: LineNote): boolean {
  return note.type === 'merged'
}

/** The request the agent is blocked on, if any: unanswered, in the running turn. */
/** The requests the running turn waits on, oldest first, so they are answered in order. */
function waitingRequests(transcript: Transcript): AgentRequest[] {
  const turn = transcript.turns.at(-1)
  if (turn?.status !== 'running') return []
  return turn.items.flatMap((item) =>
    item.kind.type === 'request' && item.kind.answer === null ? [item.kind] : [],
  )
}

/** The thread's composer, offering the worktree's files for `@` and the agent's commands for `/`. */
function ThreadComposer({
  thread,
  ...props
}: ComponentProps<typeof Composer> & { thread: Thread }) {
  const files = useThreadFiles()?.files
  const commands = useCommands(thread.project, thread.provider, props.draft)
  const suggest = useMemo(
    () => fileSuggest(files ?? [], commandSuggest(commands)),
    [files, commands],
  )
  return <Composer {...props} suggest={suggest} />
}
