import type { AgentRequest, Item, PromptSource, ToolKind } from '@ferro/protocol'
import {
  Alert02Icon,
  AiBrain01Icon,
  ArrowRight01Icon,
  Cancel01Icon,
  CheckListIcon,
  CommandLineIcon,
  File01Icon,
  Globe02Icon,
  Loading03Icon,
  PencilEdit02Icon,
  Search01Icon,
  StopCircleIcon,
  Tick02Icon,
  ToolsIcon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { type ReactNode, useEffect, useState } from 'react'

import { Icon } from '@/components/icon'
import { LineNoteView } from '@/features/line/line-note'
import { cn } from '@/lib/utils'

import { Markdown } from './markdown'
import { activity, blocks, summary } from './steps'
import type { Transcript, Turn } from './transcript'

const CLOCK_TICK_MS = 1000

/** The thread's turns; `agent` names who did the work. */
export function TranscriptView({ transcript, agent }: { transcript: Transcript; agent: string }) {
  return transcript.turns.map((turn) => <TurnView key={turn.id} turn={turn} agent={agent} />)
}

function TurnView({ turn, agent }: { turn: Turn; agent: string }) {
  return (
    <>
      {turn.source === 'user' ? (
        <UserMessage text={turn.prompt} />
      ) : (
        <FerroPrompt source={turn.source} prompt={turn.prompt} agent={agent} />
      )}
      {blocks(turn.items).map((block) =>
        block.type === 'steps' ? (
          <StepsFold key={block.items[0]?.id} items={block.items} />
        ) : (
          <ItemView key={block.item.id} item={block.item} agent={agent} />
        ),
      )}
      {turn.status === 'running' ? <LiveLine turn={turn} /> : <TurnEnd turn={turn} />}
      {turn.after.map((note, index) => (
        <LineNoteView
          key={`${note.type}:${note.at}`}
          note={note}
          // Checks after a local commit ran on the change caught up with what landed first.
          caughtUp={turn.after.slice(0, index).some((each) => each.type === 'shipped')}
        />
      ))}
    </>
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

function UserMessage({ text }: { text: string }) {
  return (
    <div className="mt-2.5 mb-1.5 flex justify-end">
      <div className="max-w-[82%] rounded-3xl bg-raised px-3.25 py-2.25 text-[13.5px] leading-[1.55] whitespace-pre-wrap">
        {text}
      </div>
    </div>
  )
}

function StepsFold({ items }: { items: Item[] }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="mt-4.5 mb-2 flex w-full items-center gap-2 text-left text-[12.5px] text-muted-foreground hover:text-subtle-foreground focus-visible:text-subtle-foreground"
      >
        <Icon
          icon={ArrowRight01Icon}
          className={cn('transition-transform duration-150', open && 'rotate-90')}
        />
        <span>{summary(items)}</span>
      </button>
      {open && (
        <div className="mb-2.5 ml-1.5 border-l-[1.5px] border-border pl-4">
          {items.map((item) => (
            <Step key={item.id} item={item} />
          ))}
        </div>
      )}
    </>
  )
}

const STEP: Record<ToolKind['type'], { icon: IconSvgElement; verb: string }> = {
  command: { icon: CommandLineIcon, verb: 'Ran' },
  read: { icon: File01Icon, verb: 'Read' },
  edit: { icon: PencilEdit02Icon, verb: 'Edited' },
  search: { icon: Search01Icon, verb: 'Searched' },
  web: { icon: Globe02Icon, verb: 'Looked up' },
  agent: { icon: AiBrain01Icon, verb: 'Delegated' },
  mcp: { icon: ToolsIcon, verb: 'Used' },
  other: { icon: ToolsIcon, verb: 'Used' },
}

function Step({ item }: { item: Item }) {
  const { kind } = item
  if (kind.type === 'reasoning') {
    return (
      <div className="flex items-start gap-2 py-0.75 text-[12.5px] text-subtle-foreground">
        <Icon icon={AiBrain01Icon} className="mt-0.75" />
        <span className="line-clamp-3 whitespace-pre-wrap text-muted-foreground">{kind.text}</span>
      </div>
    )
  }
  if (kind.type !== 'tool') return null
  const step = STEP[kind.kind.type]
  const tool = kind.kind
  return (
    <div className="flex min-w-0 items-center gap-2 py-0.75 text-[12.5px] text-subtle-foreground">
      <Icon
        icon={
          item.status === 'running'
            ? Loading03Icon
            : item.status === 'failed'
              ? Cancel01Icon
              : step.icon
        }
        className={cn(
          item.status === 'running' && 'animate-spin',
          item.status === 'failed' && 'text-destructive',
        )}
      />
      <span className="flex-none">{step.verb}</span>
      <span className="truncate font-mono text-[12px] tracking-normal text-muted-foreground">
        {kind.target}
      </span>
      {tool.type === 'edit' && (
        <span className="flex-none font-mono text-[11.5px] tracking-normal">
          <span className="text-progress">+{tool.added}</span>{' '}
          <span className="text-destructive">−{tool.removed}</span>
        </span>
      )}
    </div>
  )
}

function ItemView({ item, agent }: { item: Item; agent: string }) {
  const { kind } = item
  switch (kind.type) {
    case 'userMessage':
      return <UserMessage text={kind.text} />
    case 'assistantMessage':
      return kind.text === '' ? null : (
        <div className="text-[14px] leading-[1.62] text-foreground">
          <Markdown text={kind.text} />
        </div>
      )
    case 'plan':
      return (
        <div className="my-1.5 mb-2.5 rounded-xl bg-raised px-3.5 py-3">
          <Stamp icon={CheckListIcon}>Plan · {kind.steps.length} steps</Stamp>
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
    case 'request':
      return kind.answer ? <AnsweredStamp request={kind} /> : null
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
      return kind.kind.type === 'agent' ? (
        <Helper
          task={kind.target}
          steps={kind.kind.steps}
          report={kind.report}
          status={item.status}
        />
      ) : null
    case 'reasoning':
      return null
  }
}

/** A subagent the agent handed part of the work to: what it was asked, how far it got, what it found. */
function Helper({
  task,
  steps,
  report,
  status,
}: {
  task: string
  steps: number
  report: string | undefined
  status: Item['status']
}) {
  const [open, setOpen] = useState(false)
  const icon =
    status === 'running' ? Loading03Icon : status === 'failed' ? Cancel01Icon : AiBrain01Icon
  const row = (
    <>
      <Icon
        icon={icon}
        className={cn(
          status === 'running' && 'animate-spin',
          status === 'failed' && 'text-destructive',
        )}
      />
      <span className="flex-none text-subtle-foreground">Helper</span>
      <span className="truncate">{task}</span>
      {steps > 0 && (
        <span className="ml-auto flex-none tabular-nums">
          {steps} {steps === 1 ? 'step' : 'steps'}
        </span>
      )}
      {report && (
        <Icon
          icon={ArrowRight01Icon}
          className={cn(
            'flex-none transition-transform duration-150',
            steps === 0 && 'ml-auto',
            open && 'rotate-90',
          )}
        />
      )}
    </>
  )
  const rowClass =
    'mt-3 mb-2 flex w-full min-w-0 items-center gap-2 text-left text-[12.5px] text-muted-foreground'
  if (!report) return <div className={rowClass}>{row}</div>
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn(
          rowClass,
          'hover:text-subtle-foreground focus-visible:text-subtle-foreground',
        )}
      >
        {row}
      </button>
      {open && (
        <div className="mb-2.5 ml-1.5 border-l-[1.5px] border-border pl-4 text-[13px] leading-[1.55] text-subtle-foreground">
          <Markdown text={report} />
        </div>
      )}
    </>
  )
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

function TurnEnd({ turn }: { turn: Turn }) {
  if (turn.status === 'failed') {
    return <Problem title="Stopped with an error" detail={turn.error} />
  }
  if (turn.status === 'interrupted') {
    return <Stamp icon={StopCircleIcon}>{turn.error ?? 'You stopped this turn'}</Stamp>
  }
  return null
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

function Problem({ title, detail }: { title: string; detail: string | null }) {
  return (
    <div className="my-3 grid grid-cols-[auto_1fr] items-start gap-2.5 rounded-xl bg-raised px-3.5 py-2.75">
      <Icon icon={Alert02Icon} size="lg" className="text-destructive" />
      <div className="min-w-0">
        <div className="text-[13px] font-medium">{title}</div>
        {detail && (
          <div className="mt-1.5 text-[12px] break-words whitespace-pre-wrap text-muted-foreground">
            {detail}
          </div>
        )}
      </div>
    </div>
  )
}

/** What the running turn is doing, and for how long. */
function LiveLine({ turn }: { turn: Turn }) {
  const now = useNow()
  const { verb, target } = activity(turn.items)
  return (
    <div className="mt-4 mb-1 flex items-center gap-2 text-[12.5px] text-subtle-foreground">
      <Icon icon={Loading03Icon} className="animate-spin" />
      <span className="flex-none">{verb}</span>
      {target && (
        <span className="truncate font-mono text-[12px] tracking-normal text-muted-foreground">
          {target}
        </span>
      )}
      <span className="ml-auto text-muted-foreground tabular-nums">
        {elapsed(now - turn.startedAt)}
      </span>
    </div>
  )
}

function useNow(): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), CLOCK_TICK_MS)
    return () => clearInterval(timer)
  }, [])
  return now
}

function elapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
