import type { AgentRequest, Item, PromptSource, Runtime } from '@ferro/protocol'
import {
  Alert02Icon,
  ArrowRight01Icon,
  Cancel01Icon,
  CheckListIcon,
  Copy01Icon,
  HandPointingRight01Icon,
  Loading03Icon,
  StopCircleIcon,
  Tick02Icon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { type ReactNode, useState } from 'react'

import { Icon, IconAction } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { Marker, MarkerContent, MarkerIcon } from '@/components/ui/marker'
import { MessageScrollerItem } from '@/components/ui/message-scroller'
import { modelName } from '@/features/agents/names'
import { useAgents } from '@/features/agents/store'
import { LineNoteView } from '@/features/line/line-note'
import { cn } from '@/lib/utils'

import { when } from './ago'
import { cost, duration, seconds } from './durations'
import { Markdown } from './markdown'
import { useClock } from './now'
import { blocks } from './steps'
import { HelperBlock, StepsBlock, ThinkingRow, type TraceContext } from './trace-steps'
import type { Transcript, Turn } from './transcript'

const TIME = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const DAY = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
const DAY_MS = 86_400_000
const COPIED_MS = 1200

interface TranscriptProps {
  transcript: Transcript
  /** Who did the work, as the thread names it. */
  agent: string
  runtime: Runtime
  /** The worktree, so paths in steps show from it. */
  root: string
  /** Asks the agent to pick up a turn the user stopped; missing where it can't. */
  onContinue: (() => void) | null
}

/** The thread's turns, each prompt an anchor the scroller can bring to the top. */
export function TranscriptView({ transcript, agent, runtime, root, onContinue }: TranscriptProps) {
  const { turns } = transcript
  return turns.map((turn, index) => {
    const previous = turns[index - 1]
    const day = dayLabel(turn.startedAt, previous?.startedAt ?? null)
    const last = index === turns.length - 1
    return (
      <TurnView
        key={turn.id}
        turn={turn}
        day={day}
        last={last}
        agent={agent}
        runtime={runtime}
        root={root}
        onContinue={last ? onContinue : null}
      />
    )
  })
}

function TurnView({
  turn,
  day,
  last,
  agent,
  runtime,
  root,
  onContinue,
}: {
  turn: Turn
  day: string | null
  last: boolean
  agent: string
  runtime: Runtime
  root: string
  onContinue: (() => void) | null
}) {
  const running = turn.status === 'running'
  const turnBlocks = blocks(turn.items)
  const context: TraceContext = { root, times: turn.times }
  const tail = turnBlocks.at(-1)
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
  return (
    <>
      <MessageScrollerItem messageId={turn.id} scrollAnchor={turn.source === 'user'}>
        {day && (
          <Marker variant="separator" className="mt-5 mb-2 text-[11.5px]">
            <MarkerContent>{day}</MarkerContent>
          </Marker>
        )}
        {turn.source === 'user' ? (
          <UserMessage text={turn.prompt} at={turn.startedAt} />
        ) : (
          <FerroPrompt source={turn.source} prompt={turn.prompt} agent={agent} />
        )}
      </MessageScrollerItem>
      <MessageScrollerItem messageId={`${turn.id}:body`} className="group/turn">
        {turnBlocks.map((block) => {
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
        })}
        {running &&
          tail?.type !== 'steps' &&
          tail?.item.status !== 'running' &&
          !streaming &&
          !waiting && <LoneThinking since={lastEnd} />}
        <TurnEnd turn={turn} last={last} runtime={runtime} onContinue={onContinue} />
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
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="mt-3 mb-2 flex w-full items-center gap-2 text-left text-[12.5px] text-muted-foreground hover:text-subtle-foreground focus-visible:text-subtle-foreground"
      >
        <Icon
          icon={ArrowRight01Icon}
          className={cn('transition-transform duration-150', open && 'rotate-90')}
        />
        <span>
          Ferro sent {SENT_BACK[source]} to {agent}
        </span>
      </button>
      {open && (
        <div className="mb-2.5 ml-1.5 border-l-[1.5px] border-border pl-4 text-[12px] whitespace-pre-wrap text-muted-foreground">
          {prompt}
        </div>
      )}
    </>
  )
}

/** What the user sent, with when and a way to copy it, shown on hover so the thread stays quiet. */
function UserMessage({ text, at }: { text: string; at: number | null }) {
  return (
    <div className="group/message relative mt-2.5 mb-1.5 flex flex-col items-end">
      <div className="max-w-[82%] rounded-3xl bg-raised px-3.25 py-2.25 text-[13.5px] leading-[1.55] whitespace-pre-wrap">
        {text}
      </div>
      <div className="absolute top-full right-0 z-10 flex h-6 items-center gap-0.5 opacity-0 transition-opacity duration-(--duration-base) group-focus-within/message:opacity-100 group-hover/message:opacity-100">
        {at !== null && (
          <time
            dateTime={new Date(at).toISOString()}
            title={when(at)}
            className="mr-1 text-[11.5px] text-muted-foreground tabular-nums"
          >
            {TIME.format(at)}
          </time>
        )}
        <CopyText text={text} label="Copy message" />
      </div>
    </div>
  )
}

function ItemView({ item, agent }: { item: Item; agent: string }) {
  const { kind } = item
  switch (kind.type) {
    case 'userMessage':
      return <UserMessage text={kind.text} at={null} />
    case 'assistantMessage':
      return kind.text === '' ? null : (
        <div className="text-[14px] leading-[1.62] text-foreground">
          <Markdown text={kind.text} />
        </div>
      )
    case 'plan': {
      const done = kind.steps.filter((step) => step.status === 'done').length
      return (
        <div className="my-1.5 mb-2.5 rounded-xl bg-raised px-3.5 py-3">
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
        </div>
      )
    }
    case 'request':
      return kind.answer ? <AnsweredStamp request={kind} /> : <WaitingRow request={kind} />
    case 'compaction':
      return (
        <Stamp
          icon={item.status === 'running' ? Loading03Icon : Tick02Icon}
          spin={item.status === 'running'}
        >
          {item.status === 'running' ? 'Compacting the conversation' : 'Compacted the conversation'}
        </Stamp>
      )
    case 'error':
      return <Problem title={`${agent} hit an error`} detail={kind.message} />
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

/** How the turn ended: an error to read, a stop to pick up from, or what the work took. */
function TurnEnd({
  turn,
  last,
  runtime,
  onContinue,
}: {
  turn: Turn
  last: boolean
  runtime: Runtime
  onContinue: (() => void) | null
}) {
  const models = useAgents(
    (state) => state.agents?.find((agent) => agent.runtime === runtime)?.models,
  )
  const took = turn.totals.durationMs
  switch (turn.status) {
    case 'running':
      return null
    case 'failed':
      return <Problem title="Stopped with an error" detail={turn.error} />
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
            <Button variant="ghost" onClick={onContinue} className="-my-1 h-6 px-2">
              Continue
            </Button>
          )}
        </Marker>
      )
    case 'completed': {
      const parts = [
        took !== null && `Worked for ${duration(took)}`,
        turn.totals.model && modelName(turn.totals.model, models ?? []),
        turn.totals.costMicros !== null && cost(turn.totals.costMicros),
      ].filter(Boolean)
      if (parts.length === 0) return null
      return (
        <div
          className={cn(
            'mt-2 mb-1 text-[12px] text-muted-foreground tabular-nums',
            // Older turns keep it out of the way until the pointer comes by.
            !last &&
              'opacity-0 transition-opacity duration-(--duration-base) group-hover/turn:opacity-100',
          )}
        >
          {parts.join(' · ')}
        </div>
      )
    }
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
      <Icon icon={icon} className={cn(spin && 'animate-spin')} />
      {children}
    </div>
  )
}

/** Past this many lines an error folds, with a way to read all of it. */
const ERROR_LINES = 6

function Problem({ title, detail }: { title: string; detail: string | null }) {
  const [all, setAll] = useState(false)
  const long = (detail?.split('\n').length ?? 0) > ERROR_LINES
  return (
    <div className="my-3 grid grid-cols-[auto_1fr] items-start gap-2.5 rounded-xl bg-raised px-3.5 py-2.75">
      <Icon icon={Alert02Icon} size="lg" className="text-destructive" />
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <div className="flex-1 text-[13px] font-medium">{title}</div>
          {detail && <CopyText text={detail} label="Copy error" />}
        </div>
        {detail && (
          <div
            className={cn(
              'mt-1.5 text-[12px] break-words whitespace-pre-wrap text-muted-foreground',
              long && !all && 'line-clamp-6',
            )}
          >
            {detail}
          </div>
        )}
        {long && !all && (
          <button
            type="button"
            onClick={() => setAll(true)}
            className="mt-1 text-[12px] text-subtle-foreground hover:text-foreground"
          >
            Show all
          </button>
        )}
      </div>
    </div>
  )
}

function CopyText({ text, label }: { text: string; label: string }) {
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
