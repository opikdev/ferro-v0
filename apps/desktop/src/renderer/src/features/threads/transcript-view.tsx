import type { AgentRequest, Attachment, Item, PromptSource } from '@ferro/protocol'
import {
  Alert02Icon,
  ArrowRight01Icon,
  Cancel01Icon,
  CheckListIcon,
  GitBranchIcon,
  HandPointingRight01Icon,
  RepeatIcon,
  Tick02Icon,
  StopCircleIcon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { Fragment, type ReactNode, useState } from 'react'

import { Icon, IconAction } from '@/components/icon'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Marker, MarkerContent, MarkerIcon } from '@/components/ui/marker'
import { MessageScrollerItem } from '@/components/ui/message-scroller'
import { Spinner } from '@/components/ui/spinner'
import { LineNoteView, SetupNoteView } from '@/features/line/line-note'
import { cn } from '@/lib/utils'

import { seconds } from './durations'
import { Markdown } from './markdown'
import { useClock } from './now'
import { promptHolder } from './search'
import { answerStart, type Block, blockItemIds, blocks, failures } from './steps'
import { HelperBlock, StepsBlock, ThinkingRow, type TraceContext, WorkFold } from './trace-steps'
import { type Steer, steerParts, type Transcript, type Turn } from './transcript'
import { CopyText, type MessageActions, MessageTime, UserMessage } from './user-message'

const DAY = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
const DAY_MS = 86_400_000

interface TranscriptProps {
  transcript: Transcript
  /** Who did the work, as the thread names it. */
  agent: string
  /** The worktree, so paths in steps show from it. */
  root: string
  /** Asks the agent to pick up a turn the user stopped; missing where it can't. */
  onContinue: (() => void) | null
  /** Taking turns back and resending them; missing while the thread can't go back. */
  rewind: TurnRewind | null
  /** Opens the project's setup, for a setup command that waits for the user's trust. */
  reviewSetup: () => void
  /** Starts a new thread from a finished turn; missing where the thread can't be forked. */
  fork: ((turn: Turn) => void) | null
  /** Opens the thread this one was forked from, while it's still there. */
  openOrigin: (() => void) | null
}

export interface TurnRewind {
  rewind: (turn: Turn) => void
  resend: (turn: Turn, prompt: string, attachments: readonly Attachment[]) => void
}

/** The thread's turns, each prompt an anchor the scroller can bring to the top. */
export function TranscriptView({
  transcript,
  agent,
  root,
  onContinue,
  rewind,
  reviewSetup,
  fork,
  openOrigin,
}: TranscriptProps) {
  const { turns } = transcript
  return turns.map((turn, index) => {
    const later = turns.slice(index + 1).filter((each) => each.source === 'user').length
    const previous = turns[index - 1]
    const day = dayLabel(turn.startedAt, previous?.startedAt ?? null)
    const last = index === turns.length - 1
    return (
      <Fragment key={turn.id}>
        <TurnView
          turn={turn}
          day={day}
          last={last}
          agent={agent}
          root={root}
          onContinue={last ? onContinue : null}
          reviewSetup={reviewSetup}
          onFork={fork && (() => fork(turn))}
          actions={
            rewind && {
              later,
              rewind: () => rewind.rewind(turn),
              resend: (prompt, attachments) => rewind.resend(turn, prompt, attachments),
            }
          }
        />
        {transcript.fork?.turn === turn.id && (
          <ForkedMarker title={transcript.fork.title} onOpen={openOrigin} />
        )}
      </Fragment>
    )
  })
}

/** Where a fork split off; the turns above it came from the thread it names. */
function ForkedMarker({ title, onOpen }: { title: string; onOpen: (() => void) | null }) {
  return (
    <Marker variant="separator" className="mt-5 mb-2 text-[11.5px]">
      <MarkerIcon>
        <Icon icon={GitBranchIcon} />
      </MarkerIcon>
      <MarkerContent>
        Forked from{' '}
        {onOpen ? (
          <Button
            variant="link"
            onClick={onOpen}
            className="inline h-auto p-0 font-[inherit] text-[length:inherit] underline-offset-2 hover:underline"
          >
            {title}
          </Button>
        ) : (
          title
        )}
      </MarkerContent>
    </Marker>
  )
}

function TurnView({
  turn,
  day,
  last,
  agent,
  root,
  onContinue,
  reviewSetup,
  onFork,
  actions,
}: {
  turn: Turn
  day: string | null
  last: boolean
  agent: string
  root: string
  onContinue: (() => void) | null
  reviewSetup: () => void
  onFork: (() => void) | null
  actions: MessageActions | null
}) {
  const running = turn.status === 'running'
  const turnBlocks = blocks(turn.items)
  const context: TraceContext = { root, times: turn.times }
  // While it runs, each message the user added sits where it went in.
  const parts = running
    ? steerParts(turn).map((part) => ({ steer: part.steer, blocks: blocks(part.items) }))
    : []
  const tail = running ? parts.at(-1)?.blocks.at(-1) : turnBlocks.at(-1)
  const streaming = turn.items.some(
    (item) => item.status === 'running' && item.kind.type === 'assistantMessage',
  )
  const waiting = turn.items.some(
    (item) => item.kind.type === 'request' && item.kind.answer === null,
  )
  const lastEnd = Math.max(
    turn.startedAt,
    ...Object.values(turn.times).map((time) => time.end ?? time.start),
  )
  // Once the turn ends, its work folds under one line and the answer it ended on stays out.
  const split = running ? 0 : answerStart(turnBlocks)
  const work = turnBlocks.slice(0, split)
  const answer = turnBlocks.slice(split)
  const show = (block: Block) => {
    switch (block.type) {
      case 'steps':
        return (
          <StepsBlock
            key={block.id}
            rows={block.rows}
            context={context}
            live={running && block === tail && !waiting ? { since: lastEnd } : null}
          />
        )
      case 'helper':
        return block.item.kind.type === 'tool' ? (
          <HelperBlock
            key={block.id}
            item={block.item}
            tool={block.item.kind}
            steps={block.steps}
            context={context}
          />
        ) : null
      case 'item':
        return <ItemView key={block.id} item={block.item} agent={agent} />
    }
  }
  return (
    <>
      <MessageScrollerItem messageId={turn.id} scrollAnchor={turn.source === 'user'}>
        {day && (
          <Marker variant="separator" className="mt-5 mb-2 text-[11.5px]">
            <MarkerContent>{day}</MarkerContent>
          </Marker>
        )}
        {turn.source === 'user' ? (
          <UserMessage
            text={turn.prompt}
            attachments={turn.attachments}
            at={turn.startedAt}
            holder={promptHolder(turn.id)}
            actions={actions}
          />
        ) : (
          <FerroPrompt source={turn.source} prompt={turn.prompt} agent={agent} />
        )}
      </MessageScrollerItem>
      <MessageScrollerItem messageId={`${turn.id}:body`} className="group/turn">
        {turn.setup && <SetupNoteView note={turn.setup} onReview={reviewSetup} />}
        {!running && (work.length > 0 || turn.totals.durationMs !== null) && (
          <WorkFold
            took={turn.totals.durationMs}
            ids={work.flatMap(blockItemIds)}
            failed={turn.status === 'failed'}
            trouble={failures(turn.items)}
          >
            {work.map(show)}
          </WorkFold>
        )}
        {running
          ? parts.map((part) => (
              <Fragment key={part.steer?.at ?? 'start'}>
                {part.steer && <SteerMessage steer={part.steer} />}
                {part.blocks.map(show)}
              </Fragment>
            ))
          : // Once it ends, the messages stay in view above the answer they shaped.
            turn.steers.map((steer) => <SteerMessage key={steer.at} steer={steer} />)}
        {!running && answer.map(show)}
        {running &&
          tail?.type !== 'steps' &&
          tail?.item.status !== 'running' &&
          !streaming &&
          !waiting && <LoneThinking since={lastEnd} />}
        <TurnEnd
          turn={turn}
          reply={replyText(answer)}
          onFork={onFork}
          onContinue={onContinue}
          // Trying again only makes sense for the latest turn, with the user's own words.
          onRetry={
            last && actions && turn.source === 'user'
              ? () => actions.resend(turn.prompt, turn.attachments)
              : null
          }
        />
        {turn.after.map((note, index) => (
          <LineNoteView
            key={`${note.type}:${note.at}`}
            note={note}
            // Checks after a local commit ran on the change caught up with what landed first.
            caughtUp={turn.after.slice(0, index).some((each) => each.type === 'shipped')}
          />
        ))}
      </MessageScrollerItem>
    </>
  )
}

function SteerMessage({ steer }: { steer: Steer }) {
  return (
    <UserMessage
      text={steer.prompt}
      attachments={steer.attachments}
      at={steer.at}
      holder={null}
      actions={null}
    />
  )
}

function LoneThinking({ since }: { since: number }) {
  const now = useClock()
  return (
    <div className="mt-4 mb-1 flex">
      <ThinkingRow since={since} now={now} />
    </div>
  )
}

const SENT_BACK: Record<Exclude<PromptSource, 'user'>, string> = {
  checks: 'the failing checks',
  review: "the Reviewer's notes",
  ci: 'the CI failure',
  conflict: 'the conflict with the base branch',
}

/** A fix round: what Ferro sent the agent, folded, since the note above already says why. */
function FerroPrompt({
  source,
  prompt,
  agent,
}: {
  source: Exclude<PromptSource, 'user'>
  prompt: string
  agent: string
}) {
  return (
    <Collapsible>
      <CollapsibleTrigger
        render={
          <Button
            variant="link"
            className="group/prompt mt-3 mb-2 h-auto w-full justify-start gap-2 p-0 text-left text-[12.5px] font-normal text-muted-foreground hover:text-subtle-foreground focus-visible:text-subtle-foreground"
          />
        }
      >
        <Icon
          icon={ArrowRight01Icon}
          className="transition-transform duration-150 group-aria-expanded/prompt:rotate-90"
        />
        <span>
          Ferro sent {SENT_BACK[source]} to the {agent.toLowerCase()}
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="mb-2.5 ml-1.5 border-l-[1.5px] border-border pl-4 text-[12px] whitespace-pre-wrap text-muted-foreground">
          {prompt}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** What the user sent, with when and a way to copy it, shown on hover so the thread stays quiet. */
function ItemView({ item, agent }: { item: Item; agent: string }) {
  const { kind } = item
  switch (kind.type) {
    case 'userMessage':
      return <UserMessage text={kind.text} at={null} holder={null} actions={null} />
    case 'assistantMessage':
      return kind.text === '' ? null : (
        <div data-search={item.id} className="text-[14px] leading-[1.62] text-foreground">
          <Markdown text={kind.text} />
        </div>
      )
    case 'plan': {
      const done = kind.steps.filter((step) => step.status === 'done').length
      return (
        <Card className="my-1.5 mb-2.5 block bg-raised px-3.5 py-3 text-[length:inherit] shadow-none">
          <Stamp icon={CheckListIcon}>
            Plan · {done} of {kind.steps.length} done
          </Stamp>
          <ol className="mt-1.5 list-decimal pl-5 text-subtle-foreground">
            {kind.steps.map((step) => (
              <li
                key={step.text}
                className={cn(
                  'py-0.5',
                  step.status === 'done' &&
                    'text-muted-foreground line-through decoration-muted-foreground',
                  step.status === 'active' && 'text-foreground',
                )}
              >
                {step.text}
              </li>
            ))}
          </ol>
        </Card>
      )
    }
    case 'request':
      return kind.answer ? <AnsweredStamp request={kind} /> : <WaitingRow request={kind} />
    case 'compaction':
      return (
        <Stamp icon={Tick02Icon} spin={item.status === 'running'}>
          {item.status === 'running' ? 'Compacting the conversation' : 'Compacted the conversation'}
        </Stamp>
      )
    case 'error':
      return <Problem title={`${agent} hit an error`} detail={kind.message} onRetry={null} />
    case 'tool':
    case 'reasoning':
      return null
  }
}

/** The agent is blocked on the user: said here too, so scrolling back up still shows why. */
function WaitingRow({ request }: { request: AgentRequest }) {
  return (
    <Marker render={<output />} className="mt-3 mb-1.5 text-attention">
      <MarkerIcon>
        <Icon icon={HandPointingRight01Icon} />
      </MarkerIcon>
      <MarkerContent className="truncate">Waiting for you: {asked(request)}</MarkerContent>
    </Marker>
  )
}

function asked({ kind }: AgentRequest): string {
  switch (kind.type) {
    case 'approval':
      return kind.summary
    case 'question':
      return kind.questions[0]?.prompt ?? 'a question'
    case 'planReview':
      return 'review the plan'
  }
}

function AnsweredStamp({ request }: { request: AgentRequest }) {
  return (
    <Stamp icon={request.answer?.type === 'deny' ? Cancel01Icon : Tick02Icon}>
      <span className="truncate">{answered(request)}</span>
    </Stamp>
  )
}

function answered({ kind, answer }: AgentRequest): string {
  const subject = kind.type === 'approval' ? kind.summary : 'the plan'
  switch (answer?.type) {
    case 'deny':
      return kind.type === 'question' ? 'You declined to answer' : `You declined: ${subject}`
    case 'answers':
      if (kind.type === 'planReview') return 'You asked for changes to the plan'
      return `You answered: ${answer.answers.map((chosen) => chosen.join(', ')).join('; ')}`
    case 'allow':
    case 'allowAlways':
      return kind.type === 'planReview' ? 'You approved the plan' : `You allowed: ${subject}`
    case undefined:
      return ''
  }
}

/** How the turn ended: an error to read, a stop to pick up from, or a way to ask again. */
/** The reply's words as the agent wrote them, Markdown and all, without its steps. */
function replyText(answer: readonly Block[]): string {
  return answer
    .flatMap((block) =>
      block.type === 'item' && block.item.kind.type === 'assistantMessage'
        ? [block.item.kind.text]
        : [],
    )
    .join('\n\n')
    .trim()
}

function TurnEnd({
  turn,
  reply,
  onFork,
  onContinue,
  onRetry,
}: {
  turn: Turn
  reply: string
  onFork: (() => void) | null
  onContinue: (() => void) | null
  onRetry: (() => void) | null
}) {
  const took = turn.totals.durationMs
  switch (turn.status) {
    case 'running':
      return null
    case 'failed':
      return <Problem title="Stopped with an error" detail={turn.error} onRetry={onRetry} />
    case 'interrupted':
      return (
        <Marker className="mt-3 mb-1.5">
          <MarkerIcon>
            <Icon icon={StopCircleIcon} />
          </MarkerIcon>
          <MarkerContent>
            {turn.error ?? 'You stopped this turn'}
            {took !== null && ` after ${seconds(took)}`}
          </MarkerContent>
          {onContinue && (
            <Button
              size="xs"
              variant="ghost"
              onClick={onContinue}
              className="-my-1 gap-1.5 px-2 text-[12.5px]"
            >
              Continue
            </Button>
          )}
        </Marker>
      )
    case 'completed':
      // Model and cost aren't shown per turn; what the user can do with the reply shows on hover.
      return (
        <div className="mt-2 mb-1 flex h-6 items-center gap-0.5 opacity-0 transition-opacity duration-(--duration-base) group-focus-within/turn:opacity-100 group-hover/turn:opacity-100">
          {reply && <CopyText text={reply} label="Copy reply" />}
          {onFork && (
            <IconAction
              icon={GitBranchIcon}
              label="Fork from here"
              className="-my-1 size-6"
              onClick={onFork}
            />
          )}
          {onRetry && (
            <IconAction
              icon={RepeatIcon}
              label="Try again"
              className="-my-1 size-6"
              onClick={onRetry}
            />
          )}
          {turn.endedAt !== null && <MessageTime at={turn.endedAt} className="ml-1" />}
        </div>
      )
  }
}

function Stamp({
  icon,
  spin = false,
  children,
}: {
  icon: IconSvgElement
  spin?: boolean
  children: ReactNode
}) {
  return (
    <div className="mb-1.5 flex max-w-full items-center gap-1.5 text-[12px] text-muted-foreground">
      {spin ? <Spinner className="size-3.5 flex-none" /> : <Icon icon={icon} />}
      {children}
    </div>
  )
}

/** Past this many lines an error folds, with a way to read all of it. */
const ERROR_LINES = 6

function Problem({
  title,
  detail,
  onRetry,
}: {
  title: string
  detail: string | null
  onRetry: (() => void) | null
}) {
  const [all, setAll] = useState(false)
  const long = (detail?.split('\n').length ?? 0) > ERROR_LINES
  return (
    <Alert className="my-3 grid-cols-[auto_1fr] gap-2.5 border-0 px-3.5 py-2.75 shadow-none [&>svg]:mt-0 [&>svg]:size-4.5">
      <Icon icon={Alert02Icon} size="lg" className="text-destructive" />
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <AlertTitle className="flex-1 text-[13px] font-medium">{title}</AlertTitle>
          {detail && <CopyText text={detail} label="Copy error" />}
        </div>
        {detail && (
          <AlertDescription
            className={cn(
              'mt-1.5 text-[12px] whitespace-pre-wrap text-muted-foreground',
              long && !all && 'line-clamp-6',
            )}
          >
            {detail}
          </AlertDescription>
        )}
        {long && !all && (
          <Button
            variant="link"
            onClick={() => setAll(true)}
            className="mt-1 h-auto rounded-none p-0 text-[12px] font-normal text-subtle-foreground hover:text-foreground"
          >
            Show all
          </Button>
        )}
        {onRetry && (
          <div className="mt-2.5 flex justify-end">
            <Button size="sm" variant="secondary" onClick={onRetry} className="px-3">
              Try again
            </Button>
          </div>
        )}
      </div>
    </Alert>
  )
}

/** "Today", "Yesterday" or the date, when `at` falls on another day than `before`. */
function dayLabel(at: number, before: number | null): string | null {
  const day = startOfDay(at)
  if (before !== null && startOfDay(before) === day) return null
  const today = startOfDay(Date.now())
  // The first turn of a thread started today needs no date above it.
  if (before === null && day === today) return null
  if (day === today) return 'Today'
  if (day === today - DAY_MS) return 'Yesterday'
  return DAY.format(at)
}

function startOfDay(at: number): number {
  const date = new Date(at)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}
