import type { Line, Thread } from '@ferro/protocol'
import { ArrowUp01Icon, Loading03Icon } from '@hugeicons/core-free-icons'
import { useState } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { useMessageScroller } from '@/components/ui/message-scroller'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { activity } from '@/features/threads/steps'
import { interruptTurn, sendTurn } from '@/features/threads/store'
import type { LineNote, Transcript } from '@/features/threads/transcript'
import { cn } from '@/lib/utils'

import {
  type LineStatus,
  lineStatus,
  type Station,
  type StationReport,
  stationReports,
} from './line-status'
import { merge, setMergeWhenGreen, ship } from './store'
import { STAGE_NAMES, WORKFLOWS } from './workflows'

const TONES: Record<LineStatus['tone'], string> = {
  progress: 'text-foreground',
  attention: 'text-attention',
  merged: 'text-merged',
  muted: 'text-subtle-foreground',
}

/** Which note each station leaves, so its row can scroll the transcript to it. */
const NOTE_OF: Partial<Record<Line['stage'], LineNote['type']>> = {
  checks: 'checksRan',
  review: 'reviewed',
  ship: 'shipped',
  merge: 'ciFinished',
}

/**
 * The workflow's progress and its gates, pinned on the composer so it never scrolls away. One
 * line says where the change is and what the user can do; opening it shows every station.
 */
export function LineWidget({
  thread,
  line,
  base,
  agent,
  transcript,
  waiting,
}: {
  thread: Thread
  line: Line
  base: string
  agent: string
  transcript: Transcript | undefined
  waiting: boolean
}) {
  const [open, setOpen] = useState(false)
  const [bar, setBar] = useState<HTMLElement | null>(null)
  const turn = transcript?.turns.at(-1)
  const doing = turn?.status === 'running' ? activity(turn.items) : null
  const settingUp = transcript?.setup?.type === 'setupStarted'
  const status = lineStatus({
    line,
    state: thread.state,
    branch: thread.worktree.branch,
    base,
    agent,
    activity: settingUp
      ? 'setting up the worktree first'
      : doing
        ? `${doing.verb} ${relative(doing.target, thread.worktree.path)}`
        : null,
    waiting,
  })
  const busy = thread.state === 'running' && !waiting
  const notes = transcript?.turns.flatMap((each) => each.after) ?? []
  const workflow = WORKFLOWS[line.workflow]
  const at = status.stations.findIndex(
    (each) => each.state === 'current' || each.state === 'waiting',
  )

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <section
        ref={setBar}
        aria-label={`Workflow: ${workflow.name}`}
        // A gate opening pulses the bar once, so it is noticed without a sound.
        key={status.action ?? 'none'}
        className={cn(
          '@container flex h-9 items-center gap-2.5 pr-1.5 pl-3 text-[12.5px]',
          status.action && 'motion-safe:animate-[gate-pulse_900ms_ease-out]',
        )}
      >
        <PopoverTrigger
          aria-label={`${workflow.name}: step ${at + 1} of ${status.stations.length}, ${status.title}. Show every step`}
          className="flex h-7 min-w-0 flex-1 items-center gap-2.5 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <MiniRail stations={status.stations} />
          {busy && status.tone === 'progress' && (
            <Icon
              icon={Loading03Icon}
              className="size-3.5 flex-none animate-spin text-muted-foreground"
            />
          )}
          <span className="min-w-0 flex-1 truncate">
            <span className={cn('font-medium', TONES[status.tone])}>{status.title}</span>
            {status.detail && (
              <span className="text-muted-foreground @max-[360px]:hidden"> · {status.detail}</span>
            )}
          </span>
          <Icon
            icon={ArrowUp01Icon}
            className={cn(
              'size-3.5 flex-none text-muted-foreground transition-transform duration-(--duration-fast)',
              open && 'rotate-180',
            )}
          />
        </PopoverTrigger>
        {!waiting && (
          <Actions thread={thread} line={line} status={status} agent={agent} base={base} />
        )}
        <span aria-live="polite" className="sr-only">
          {status.title}
        </span>
      </section>
      <PopoverContent
        side="top"
        align="start"
        sideOffset={6}
        anchor={bar}
        className="w-(--anchor-width) gap-0 p-1.5"
      >
        <p className="px-2 pt-1 pb-2 text-[11.5px] text-muted-foreground">{workflow.name}</p>
        {line.gate?.type === 'stuck' && (
          <p className="mx-2 mb-2 rounded-lg bg-attention-tint px-2.5 py-2 text-[12.5px] text-attention select-text">
            {line.gate.reason}
          </p>
        )}
        <ol>
          {stationReports(line, notes).map((report, index) => (
            <StationRow
              key={report.stage}
              report={report}
              station={status.stations[index]?.state ?? 'next'}
              transcript={transcript}
              line={line}
              thread={thread}
              onJump={() => setOpen(false)}
            />
          ))}
        </ol>
      </PopoverContent>
    </Popover>
  )
}

function relative(target: string, root: string): string {
  const prefix = root.endsWith('/') ? root : `${root}/`
  return target.startsWith(prefix) ? target.slice(prefix.length) : target
}

function MiniRail({ stations }: { stations: LineStatus['stations'] }) {
  return (
    <span aria-hidden className="flex flex-none items-center">
      {stations.map(({ stage, state }, index) => (
        <span key={stage} className="flex items-center">
          {index > 0 && (
            <span
              className={cn('h-[1.5px] w-2 bg-selected', state !== 'next' && 'bg-muted-foreground')}
            />
          )}
          <Dot state={state} />
        </span>
      ))}
    </span>
  )
}

function Dot({ state }: { state: Station }) {
  return (
    <span
      className={cn(
        'size-2.25 flex-none rounded-full border-[1.5px] border-muted-foreground',
        state === 'done' && 'border-subtle-foreground bg-subtle-foreground',
        state === 'current' &&
          'border-progress bg-card shadow-[0_0_0_3px_color-mix(in_oklch,var(--progress)_16%,transparent)]',
        state === 'waiting' &&
          'border-attention shadow-[0_0_0_3px_color-mix(in_oklch,var(--attention)_16%,transparent)]',
      )}
    />
  )
}

function Actions({
  thread,
  line,
  status,
  agent,
  base,
}: {
  thread: Thread
  line: Line
  status: LineStatus
  agent: string
  base: string
}) {
  const { pr, gate } = line
  // 6 px clear of the 36 px bar on every side, so its corners sit inside the bar's radius.
  const fit = 'h-6 rounded-md px-2.5 text-[12.5px]'
  const open = pr && line.stage === 'merge' && (
    <Button variant="ghost" className={fit} onClick={() => window.open(pr.url)}>
      Open
    </Button>
  )
  switch (status.action) {
    case 'ship':
      return (
        <Button className={fit} onClick={() => ship(thread.id)}>
          Ship change
        </Button>
      )
    case 'merge':
      return (
        <>
          {open}
          <Button className={fit} onClick={() => merge(thread.id)}>
            {pr ? 'Squash and merge' : `Merge into ${base}`}
          </Button>
        </>
      )
    case 'stuck':
      return (
        <Button
          className={fit}
          onClick={() =>
            void sendTurn(
              thread.id,
              `The ${STAGE_NAMES[line.stage].toLowerCase()} step is stuck: ${gate?.type === 'stuck' ? gate.reason : ''}. Fix it, then stop.`,
            )
          }
        >
          Ask the {agent.toLowerCase()} to fix
        </Button>
      )
    case null:
      if (line.stage === 'merge' && pr) {
        return (
          <>
            {open}
            <span className="inline-flex h-6 items-center gap-2 px-2 whitespace-nowrap text-subtle-foreground @max-[440px]:hidden">
              <span id={`merge-when-green-${thread.id}`}>Merge when green</span>
              <Switch
                aria-labelledby={`merge-when-green-${thread.id}`}
                checked={line.mergeWhenGreen}
                onCheckedChange={(next) => setMergeWhenGreen(thread.id, next)}
              />
            </span>
          </>
        )
      }
      return null
  }
}

function StationRow({
  report,
  station,
  transcript,
  line,
  thread,
  onJump,
}: {
  report: StationReport
  station: Station
  transcript: Transcript | undefined
  line: Line
  thread: Thread
  onJump: () => void
}) {
  const { scrollToMessage } = useMessageScroller()
  const noteType = NOTE_OF[report.stage]
  const turn = noteType
    ? transcript?.turns.findLast((each) => each.after.some((note) => note.type === noteType))
    : undefined
  const latestPlan = report.stage === 'build' ? planOf(transcript) : null
  const head = (
    <>
      <Dot state={station} />
      <span
        className={cn('w-16 flex-none font-medium', !report.reached && 'text-muted-foreground')}
      >
        {STAGE_NAMES[report.stage]}
      </span>
      <span
        className={cn(
          'min-w-0 flex-1 truncate',
          report.reached ? 'text-subtle-foreground' : 'text-muted-foreground',
        )}
      >
        {report.summary}
      </span>
    </>
  )
  return (
    <li>
      {turn ? (
        <button
          type="button"
          onClick={() => {
            scrollToMessage(`${turn.id}:body`)
            onJump()
          }}
          className="flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-left outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          {head}
        </button>
      ) : (
        <div className="flex h-8 items-center gap-2.5 px-2">{head}</div>
      )}
      {latestPlan && station !== 'done' && (
        <p className="pb-1.5 pl-[calc(--spacing(2)+--spacing(2.25)+--spacing(2.5))] text-[12px] text-muted-foreground">
          Plan · {latestPlan.done} of {latestPlan.total} done
          {latestPlan.active && ` · ${latestPlan.active}`}
        </p>
      )}
      {report.stage === 'build' &&
        station === 'current' &&
        thread.state === 'running' &&
        line.stage === 'build' && (
          <div className="pb-1.5 pl-[calc(--spacing(2)+--spacing(2.25)+--spacing(2.5))]">
            <Button variant="ghost" className="-ml-2 h-7" onClick={() => interruptTurn(thread.id)}>
              Stop
            </Button>
          </div>
        )}
    </li>
  )
}

function planOf(
  transcript: Transcript | undefined,
): { done: number; total: number; active: string | null } | null {
  for (const turn of transcript?.turns.toReversed() ?? []) {
    const plan = turn.items.findLast((item) => item.kind.type === 'plan')
    if (plan?.kind.type === 'plan') {
      const { steps } = plan.kind
      return {
        done: steps.filter((step) => step.status === 'done').length,
        total: steps.length,
        active: steps.find((step) => step.status === 'active')?.text ?? null,
      }
    }
  }
  return null
}
