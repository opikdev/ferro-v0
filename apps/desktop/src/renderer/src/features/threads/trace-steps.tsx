import type { Item, Tool } from '@ferro/protocol'
import {
  AiBrain01Icon,
  Cancel01Icon,
  CommandLineIcon,
  File01Icon,
  Globe02Icon,
  Loading03Icon,
  PencilEdit02Icon,
  Search01Icon,
  Shield01Icon,
  StopCircleIcon,
  ToolsIcon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { type ReactNode, useState } from 'react'

import { Icon } from '@/components/icon'
import { Badge } from '@/components/ui/badge'
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from '@/components/ui/trace'
import { CodeSnippet, DiffSnippet } from '@/features/code/code-snippet'
import { ANSI } from '@/features/code/highlight'
import { cn } from '@/lib/utils'

import { boardStep } from './board-steps'
import { clock, duration, seconds } from './durations'
import { Markdown } from './markdown'
import { useClock } from './now'
import { useHoldsFocus } from './search-focus'
import { type Row, rowItems, span, summary, toolTarget } from './steps'
import type { ItemTime } from './transcript'

/** A running run shows only its newest rows, so a 400-step turn doesn't flood the thread. */
const LIVE_ROWS = 6
/** A running helper shows fewer of its own, nested one level in. */
const LIVE_HELPER_ROWS = 3
const OUTPUT_LINES = 14
const DIFF_LINES = 16
/** Thinking streams into a box this tall, which follows its end. */
const REASONING_MAX_CLASS = 'max-h-40'

type Times = Readonly<Record<string, ItemTime>>

/** Where the thread's files live, so paths show from there; and what row knows about time. */
export interface TraceContext {
  root: string
  times: Times
}

/** A run of tool calls and thinking: one line that opens while it runs and folds when it ends. */
export function StepsBlock({
  rows,
  context,
  live,
}: {
  rows: Row[]
  context: TraceContext
  /** The turn runs and this is its newest run, so it says what the agent does now. */
  live: { since: number } | null
}) {
  const now = useClock()
  const items = rowItems(rows)
  const running = live !== null
  const [manual, setManual] = useState<boolean | null>(null)
  const [all, setAll] = useState(false)
  const holds = useHoldsFocus(items.map((item) => item.id))
  const open = holds || (manual ?? running)
  const took = span(items, context.times, now)
  const failed = items.filter((item) => item.status === 'failed').length
  const denied = items.filter((item) => item.status === 'denied').length
  const hidden = running && !all && !holds ? Math.max(0, rows.length - LIVE_ROWS) : 0
  const thinking = running && !items.some((item) => item.status === 'running')
  const lone = rows.length === 1 && rows[0]?.type === 'step' ? rows[0].item : null
  // One finished step needs no line above it saying what it did.
  if (lone && !running) {
    return (
      <Trace className="my-2">
        <StepRow item={lone} context={context} now={now} />
      </Trace>
    )
  }
  return (
    <TraceCollapsible open={open} onOpenChange={setManual} className="mt-4 mb-2">
      <TraceCollapsibleTrigger>
        <TraceLine status={running ? 'running' : undefined}>
          <TraceTitle>{summary(items) || 'Working'}</TraceTitle>
          {failed > 0 && (
            <TraceDescription className="text-destructive">{failed} failed</TraceDescription>
          )}
          {denied > 0 && <TraceDescription>{denied} denied</TraceDescription>}
          {took !== null && !running && <TraceDescription>{duration(took)}</TraceDescription>}
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent keepMounted={running}>
        <Trace>
          {hidden > 0 && (
            <button
              type="button"
              aria-label={`Show ${hidden} earlier steps`}
              onClick={() => setAll(true)}
            >
              <TraceLine>
                <TraceTitle className="text-muted-foreground">+{hidden} earlier</TraceTitle>
              </TraceLine>
            </button>
          )}
          {rows
            .slice(hidden)
            .map((row) =>
              row.type === 'step' ? (
                <StepRow key={row.item.id} item={row.item} context={context} now={now} />
              ) : (
                <ExploreRow key={row.id} items={row.items} context={context} now={now} />
              ),
            )}
          {thinking && live && <ThinkingRow since={live.since} now={now} />}
        </Trace>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

/**
 * The line every finished turn starts with, saying how long it took. Any work folds under it, so
 * the answer reads first; a search hit inside opens it.
 */
export function WorkFold({
  took,
  ids,
  failed,
  children,
}: {
  took: number | null
  ids: readonly string[]
  failed: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const holds = useHoldsFocus(ids)
  const line = (
    <TraceLine status={failed ? 'error' : undefined}>
      <TraceTitle>{took === null ? 'Worked' : `Worked for ${duration(took)}`}</TraceTitle>
    </TraceLine>
  )
  // A turn that only answered has nothing to open: the line just says how long it took.
  if (ids.length === 0) return <div className="mt-4 mb-2 text-muted-foreground">{line}</div>
  return (
    <TraceCollapsible open={holds || open} onOpenChange={setOpen} className="mt-4 mb-2">
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent>{children}</TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

/** The agent between steps, or before its first: nothing to name but the wait. */
export function ThinkingRow({ since, now }: { since: number; now: number }) {
  return (
    <TraceLine status="running">
      <TraceIcon>
        <Icon icon={Loading03Icon} className="animate-spin motion-reduce:animate-none" />
      </TraceIcon>
      <TraceTitle>Thinking</TraceTitle>
      <TraceDescription>{clock(now - since)}</TraceDescription>
    </TraceLine>
  )
}

/** Reads and searches in a row, as one line that opens to each of them. */
function ExploreRow({
  items,
  context,
  now,
}: {
  items: Item[]
  context: TraceContext
  now: number
}) {
  const running = items.some((item) => item.status === 'running')
  const holds = useHoldsFocus(items.map((item) => item.id))
  const [manual, setManual] = useState(false)
  return (
    <TraceCollapsible open={holds || manual} onOpenChange={setManual}>
      <TraceCollapsibleTrigger>
        <TraceLine status={running ? 'running' : undefined}>
          <TraceIcon>
            <Icon icon={running ? Loading03Icon : Search01Icon} className={spin(running)} />
          </TraceIcon>
          <TraceTitle>{summary(items)}</TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <Trace>
          {items.map((item) => (
            <StepRow key={item.id} item={item} context={context} now={now} />
          ))}
        </Trace>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

function StepRow({ item, context, now }: { item: Item; context: TraceContext; now: number }) {
  if (item.kind.type === 'reasoning') {
    return (
      <ReasoningRow item={item} text={item.kind.text} time={context.times[item.id]} now={now} />
    )
  }
  if (item.kind.type !== 'tool') return null
  return <ToolRow item={item} tool={item.kind} context={context} now={now} />
}

function ReasoningRow({
  item,
  text,
  time,
  now,
}: {
  item: Item
  text: string
  time: ItemTime | undefined
  now: number
}) {
  const running = item.status === 'running'
  const [manual, setManual] = useState<boolean | null>(null)
  const took = time && (time.end ?? now) - time.start
  const title = running
    ? 'Thinking'
    : item.status === 'interrupted'
      ? 'Stopped thinking'
      : took
        ? `Thought for ${seconds(took)}`
        : 'Thought'
  const line = (
    <TraceLine status={running ? 'running' : undefined}>
      <TraceIcon>
        <Icon icon={AiBrain01Icon} />
      </TraceIcon>
      <TraceTitle>{title}</TraceTitle>
    </TraceLine>
  )
  if (!text.trim()) return line
  return (
    <TraceCollapsible open={manual ?? running} onOpenChange={setManual}>
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <div
          className={cn(
            REASONING_MAX_CLASS,
            'flex flex-col-reverse overflow-y-auto text-[12.5px] whitespace-pre-wrap',
            running && 'scroll-fade-y',
          )}
        >
          {/* Reversed so the box stays at the newest line as thinking streams in. */}
          <div>{text}</div>
        </div>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

interface Look {
  icon: IconSvgElement
  /** What the row says before its target while it runs, once done, and when it failed. */
  running: string
  done: string
  failed: string
}

const LOOKS: Record<Exclude<Tool['kind']['type'], 'agent'>, Look> = {
  command: { icon: CommandLineIcon, running: 'Running', done: 'Ran', failed: 'Couldn’t run' },
  read: { icon: File01Icon, running: 'Reading', done: 'Read', failed: 'Couldn’t read' },
  edit: { icon: PencilEdit02Icon, running: 'Editing', done: 'Edited', failed: 'Couldn’t edit' },
  search: { icon: Search01Icon, running: 'Searching', done: 'Searched', failed: 'Couldn’t search' },
  web: { icon: Globe02Icon, running: 'Fetching', done: 'Fetched', failed: 'Couldn’t fetch' },
  mcp: { icon: ToolsIcon, running: 'Using', done: 'Used', failed: 'Couldn’t use' },
  other: { icon: ToolsIcon, running: 'Using', done: 'Used', failed: 'Couldn’t use' },
}

function ToolRow({
  item,
  tool,
  context,
  now,
}: {
  item: Item
  tool: Tool
  context: TraceContext
  now: number
}) {
  const holds = useHoldsFocus([item.id])
  const [manual, setManual] = useState<boolean | null>(null)
  const { kind } = tool
  if (kind.type === 'agent') return null
  const look = LOOKS[kind.type]
  const { status } = item
  const target = toolTarget(tool, context.root)
  const exitCode = tool.exitCode ?? null
  const failed = status === 'failed' || (exitCode !== null && exitCode !== 0)
  const board = kind.type === 'mcp' ? boardStep(tool, status, failed) : null
  const time = context.times[item.id]
  const took = tool.durationMs ?? (time?.end ? time.end - time.start : null)
  const title = board ? (
    board.title
  ) : failed && kind.type === 'command' && exitCode !== null ? (
    <>
      <Target>{target}</Target> exited with code {exitCode}
    </>
  ) : (
    <>
      {status === 'running'
        ? look.running
        : status === 'interrupted'
          ? 'Stopped'
          : status === 'denied'
            ? 'Denied'
            : failed
              ? look.failed
              : look.done}{' '}
      <Target>{target}</Target>
    </>
  )
  const description =
    status === 'running' && time ? (
      clock(now - time.start)
    ) : kind.type === 'edit' ? (
      <>
        <span className="text-progress">+{kind.added}</span>{' '}
        <span className="text-destructive">−{kind.removed}</span>
      </>
    ) : took !== null && kind.type === 'command' && (status === 'done' || failed) ? (
      duration(took)
    ) : null
  const line = (
    <TraceLine status={status === 'running' ? 'running' : failed ? 'error' : undefined}>
      <TraceIcon>
        <Icon
          icon={statusIcon(status, failed) ?? board?.icon ?? look.icon}
          className={spin(status === 'running')}
        />
      </TraceIcon>
      <TraceTitle>{title}</TraceTitle>
      {description && <TraceDescription>{description}</TraceDescription>}
    </TraceLine>
  )
  const body = board && !board.opens ? null : toolBody(tool, failed, target)
  if (!body) return <div data-search={item.id}>{line}</div>
  return (
    <TraceCollapsible
      data-search={item.id}
      open={holds || (manual ?? (failed && kind.type === 'command'))}
      onOpenChange={setManual}
    >
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent>{body}</TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

/** What opening a step shows: a command's output, an edit's diff, what a tool returned. */
function toolBody(tool: Tool, failed: boolean, target: string): ReactNode {
  if (tool.kind.type === 'edit' && tool.diff) {
    return (
      <DiffSnippet diff={tool.diff} maxLines={DIFF_LINES} description={`Changes to ${target}`} />
    )
  }
  if (!tool.output) return null
  return (
    <CodeSnippet
      code={tool.output}
      language={tool.kind.type === 'command' ? ANSI : undefined}
      size="sm"
      maxLines={OUTPUT_LINES}
      keep="end"
      variant={failed ? 'destructive' : 'default'}
      description={`Output of ${target}`}
    />
  )
}

/** A subagent the agent handed part of the work to: what it was asked, what it did and found. */
export function HelperBlock({
  item,
  tool,
  steps,
  context,
}: {
  item: Item
  tool: Tool
  steps: Item[]
  context: TraceContext
}) {
  const now = useClock()
  const running = item.status === 'running'
  const [manual, setManual] = useState<boolean | null>(null)
  const [all, setAll] = useState(false)
  const holds = useHoldsFocus(steps.map((step) => step.id))
  const count = Math.max(tool.kind.type === 'agent' ? tool.kind.steps : 0, steps.length)
  const time = context.times[item.id]
  const took = tool.durationMs ?? (time ? (time.end ?? now) - time.start : null)
  const failed = item.status === 'failed'
  const verb = running
    ? 'Helper'
    : failed
      ? 'Helper failed'
      : item.status === 'interrupted'
        ? 'Helper stopped'
        : 'Helper finished'
  const hidden = running && !all && !holds ? Math.max(0, steps.length - LIVE_HELPER_ROWS) : 0
  const details = [
    count > 0 && `${count} ${count === 1 ? 'step' : 'steps'}`,
    took !== null && duration(took),
  ]
    .filter(Boolean)
    .join(' · ')
  const line = (
    <TraceLine status={running ? 'running' : failed ? 'error' : undefined}>
      <TraceIcon>
        <Icon icon={statusIcon(item.status, failed) ?? AiBrain01Icon} className={spin(running)} />
      </TraceIcon>
      <TraceTitle>
        {verb}: {tool.target}
      </TraceTitle>
      {details && <TraceDescription>{details}</TraceDescription>}
      {tool.model && <Badge className="h-4.5 px-1.5 text-[11px]">{tool.model}</Badge>}
    </TraceLine>
  )
  if (steps.length === 0 && !tool.report) return <div className="mt-3 mb-2 flex">{line}</div>
  return (
    <TraceCollapsible
      open={holds || (manual ?? running)}
      onOpenChange={setManual}
      className="mt-3 mb-2"
    >
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent keepMounted={running}>
        {steps.length > 0 && (
          <Trace>
            {hidden > 0 && (
              <button
                type="button"
                aria-label={`Show ${hidden} earlier steps`}
                onClick={() => setAll(true)}
              >
                <TraceLine>
                  <TraceTitle className="text-muted-foreground">+{hidden} earlier</TraceTitle>
                </TraceLine>
              </button>
            )}
            {steps.slice(hidden).map((step) => (
              <StepRow key={step.id} item={step} context={context} now={now} />
            ))}
          </Trace>
        )}
        {tool.report && (
          <div className="mt-2 border-l-[1.5px] border-border pl-3 text-[13px] leading-[1.55] text-subtle-foreground">
            <Markdown text={tool.report} />
          </div>
        )}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

function Target({ children }: { children: string }) {
  return (
    <span className="font-mono text-[12px] tracking-normal text-muted-foreground">{children}</span>
  )
}

function statusIcon(status: Item['status'], failed: boolean): IconSvgElement | null {
  if (status === 'running') return Loading03Icon
  if (status === 'interrupted') return StopCircleIcon
  if (status === 'denied') return Shield01Icon
  if (failed) return Cancel01Icon
  return null
}

function spin(running: boolean): string {
  return running ? 'animate-spin motion-reduce:animate-none' : ''
}
