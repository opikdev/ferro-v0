import type { AgentRequest, Thread } from '@ferro/protocol'
import { ArrowDown02Icon, GitBranchIcon } from '@hugeicons/core-free-icons'
import { type CSSProperties, type ReactNode, useEffect, useState } from 'react'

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
import { AgentLabel } from '@/features/agents/agent-label'
import { AGENT_NAMES } from '@/features/agents/names'
import { CommentChips } from '@/features/changes/comment-chips'
import { clearComments, useComments, withComments } from '@/features/changes/comments'
import { LineBar } from '@/features/line/line-bar'
import { LineWork } from '@/features/line/line-work'
import { StageRail } from '@/features/line/stage-rail'
import { GoalChip } from '@/features/tasks/goal-chip'
import { GoalTasks } from '@/features/tasks/goal-tasks'

import { Composer } from './composer'
import { ProjectTile } from './project-tile'
import { RequestDock } from './request-dock'
import { interruptTurn, projectOf, sendTurn, useThreads } from './store'
import { ThreadFilesProvider } from './thread-files'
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
  const waiting = transcript && waitingRequest(transcript)
  const turnRunning = transcript?.turns.at(-1)?.status === 'running'
  // Checks, review, shipping and merging run between turns, and stop the same way.
  const running = turnRunning || thread.state === 'running'
  const { line } = thread
  const merged = line?.stage === 'done' && transcript?.turns.at(-1)?.after.some(isMerge)
  const goal = thread.kind === 'goal'
  const agent = goal ? PLANNER : AGENT_NAMES[thread.runtime]
  const comments = useComments(thread.id)
  const send = async (prompt: string) => {
    const sent = await sendTurn(thread.id, withComments(prompt, comments))
    if (sent) clearComments(thread.id)
    return sent
  }

  const lastTurn = transcript?.turns.at(-1)
  const canContinue = lastTurn?.status === 'interrupted' && !running && !merged

  return (
    <ThreadFilesProvider thread={thread} version={transcript?.seq ?? 0}>
      <MessageScrollerProvider
        autoScroll
        scrollEdgeThreshold={EDGE_PX}
        scrollPreviousItemPeek={PREVIOUS_PEEK_PX}
      >
        <div role="tabpanel" className="flex min-h-0 flex-1 flex-col">
          <MessageScroller className="flex-1">
            <FadedViewport>
              <MessageScrollerContent className="mx-auto w-full max-w-190 px-7 pt-1 pb-6 select-text">
                <header className="flex items-center gap-2.5 pt-2.5 pb-3.5">
                  {project && <ProjectTile project={project} />}
                  <h1 className="flex-1 truncate text-[16px] leading-5.5 font-medium tracking-[-0.015em]">
                    {thread.title}
                  </h1>
                  {goal ? (
                    <GoalChip goal={thread} />
                  ) : (
                    <span
                      title="Branch"
                      className="inline-flex h-6 max-w-[45%] items-center gap-1.5 rounded-full bg-raised px-2.25 font-mono text-[12px] tracking-normal text-subtle-foreground"
                    >
                      <Icon icon={GitBranchIcon} />
                      <span className="truncate">{thread.worktree.branch}</span>
                    </span>
                  )}
                </header>
                {line && <StageRail line={line} state={thread.state} />}
                {transcript ? (
                  <TranscriptView
                    transcript={transcript}
                    agent={agent}
                    runtime={thread.runtime}
                    root={thread.worktree.path}
                    onContinue={canContinue ? () => void send(CONTINUE_PROMPT) : null}
                  />
                ) : (
                  <Loading />
                )}
                {transcript?.turns.length === 0 && !running && !goal && (
                  <p className="mt-10 text-center text-muted-foreground">
                    Nothing here yet. Send the first message.
                  </p>
                )}
                {goal && <GoalTasks goal={thread} />}
                {line && thread.state === 'running' && !turnRunning && (
                  <LineWork stage={line.stage} />
                )}
              </MessageScrollerContent>
            </FadedViewport>
            {transcript && (
              <ScrollToLatest transcript={transcript} waiting={waiting !== undefined} />
            )}
          </MessageScroller>
          <div className="flex-none px-4 pb-3.5">
            <div className="mx-auto max-w-190">
              {line && project && !waiting && (
                <LineBar thread={thread} line={line} base={project.defaultBranch} />
              )}
              {merged ? null : waiting ? (
                <RequestDock key={waiting.id} thread={thread.id} agent={agent} request={waiting} />
              ) : (
                <Composer
                  key={thread.id}
                  placeholder={
                    turnRunning
                      ? `${agent} is working. Stop it to change course.`
                      : running
                        ? 'Ferro is working. Stop it to change course.'
                        : goal
                          ? 'Ask the Planner to change the plan…'
                          : 'Reply…'
                  }
                  controls={<AgentLabel thread={thread} />}
                  running={running}
                  context={transcript?.context ?? null}
                  onSend={send}
                  attachments={
                    comments.length > 0 && <CommentChips thread={thread.id} comments={comments} />
                  }
                  onStop={() => interruptTurn(thread.id)}
                />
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

/** Who answers on a goal: Ferro's read-only Planner, on the goal's agent. */
const PLANNER = 'Planner'

function isMerge(note: LineNote): boolean {
  return note.type === 'merged'
}

/** The request the agent is blocked on, if any: unanswered, in the running turn. */
function waitingRequest(transcript: Transcript): AgentRequest | undefined {
  const turn = transcript.turns.at(-1)
  if (turn?.status !== 'running') return undefined
  for (const item of turn.items.toReversed()) {
    if (item.kind.type === 'request' && item.kind.answer === null) return item.kind
  }
  return undefined
}
