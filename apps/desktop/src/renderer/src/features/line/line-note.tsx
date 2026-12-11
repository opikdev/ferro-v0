import type { CheckResult, CiCheck, Verdict } from '@ferro/protocol'
import {
  Alert02Icon,
  Cancel01Icon,
  GitCommitIcon,
  GitMergeIcon,
  GitPullRequestIcon,
  ShieldKeyIcon,
  TestTube01Icon,
  Tick02Icon,
  ViewIcon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import type { ReactNode } from 'react'

import { Icon } from '@/components/icon'
import { clock } from '@/features/threads/durations'
import { useClock } from '@/features/threads/now'
import type { LineNote, SetupNote } from '@/features/threads/transcript'
import { cn } from '@/lib/utils'

import { PROJECT_FILE } from './project-file'

const SHORT_COMMIT = 7

/** What the line did after a turn, as one row in the transcript. */
export function LineNoteView({ note, caughtUp }: { note: LineNote; caughtUp: boolean }) {
  switch (note.type) {
    case 'checksRan':
      return <ChecksNote results={note.results} round={note.round} caughtUp={caughtUp} />
    case 'reviewed':
      return <ReviewNote verdict={note.verdict} />
    case 'shipped':
      return note.pr ? (
        <Note icon={GitPullRequestIcon} title={`Opened pull request #${note.pr.number}`}>
          <Chips>
            <LinkChip href={note.pr.url}>Open on GitHub</LinkChip>
          </Chips>
        </Note>
      ) : (
        <Note icon={GitCommitIcon} title={`Committed ${note.commit.slice(0, SHORT_COMMIT)}`} />
      )
    case 'ciFinished':
      return <CiNote checks={note.checks} />
    case 'merged':
      return (
        <Note icon={GitMergeIcon} title={`Merged into ${note.into}`} tone="merged">
          <Detail>The worktree and its branch were removed.</Detail>
        </Note>
      )
    case 'lineStopped':
      return (
        <Note icon={Alert02Icon} title="The line stopped" tone="attention">
          <Detail>{note.reason}</Detail>
        </Note>
      )
  }
}

/** The worktree's setup command before the agent started: how it ran, or that it waits. */
export function SetupNoteView({ note, onReview }: { note: SetupNote; onReview: () => void }) {
  // A setup still running shows as its own row until it's done.
  if (note.type === 'setupStarted') return null
  if (note.type === 'setupSkipped') {
    return (
      <Note icon={TestTube01Icon} title="Skipped setup" tone="attention">
        <Detail>
          <code className="font-mono text-[11.5px]">{note.command}</code> · the agent was told it
          didn't run
        </Detail>
      </Note>
    )
  }
  if (note.type === 'setupUntrusted') {
    return (
      <Note icon={ShieldKeyIcon} title="Setup didn't run" tone="attention">
        <Detail>
          <code className="font-mono text-[11.5px]">{note.command}</code> · it runs once you trust
          this project's setup
        </Detail>
        <Chips>
          <button
            type="button"
            onClick={onReview}
            className={cn(CHIP, chipTone(undefined), 'hover:brightness-125')}
          >
            Review setup
          </button>
        </Chips>
      </Note>
    )
  }
  const { result } = note
  return (
    <Note
      icon={TestTube01Icon}
      title={result.passed ? `Ran setup · ${seconds(result.durationMs)}` : 'Setup failed'}
      tone={result.passed ? 'plain' : 'attention'}
    >
      <Detail>
        <code className="font-mono text-[11.5px]">{result.command}</code>
        {!result.passed && ' · the agent was told to fix it first'}
      </Detail>
      {!result.passed && (
        <details className="mt-2 text-[12px]">
          <summary className="cursor-default text-muted-foreground hover:text-subtle-foreground">
            What setup printed
          </summary>
          <pre className="mt-1.5 max-h-60 overflow-auto rounded-md bg-card p-2.5 font-mono text-[11.5px] leading-[1.5] whitespace-pre-wrap text-subtle-foreground">
            {result.output}
          </pre>
        </details>
      )}
    </Note>
  )
}

function ChecksNote({
  results,
  round,
  caughtUp,
}: {
  results: CheckResult[]
  round: number
  caughtUp: boolean
}) {
  const failed = results.filter((result) => !result.passed)
  const title =
    results.length === 0
      ? 'No checks to run'
      : failed.length === 0
        ? 'Checks passed'
        : `${failed.length} of ${results.length} checks failed`
  return (
    <Note icon={TestTube01Icon} title={round > 0 ? `${title} · after fix round ${round}` : title}>
      {results.length === 0 ? (
        <Detail>
          Ferro found no test, lint or typecheck to run. Name them in{' '}
          <code className="font-mono text-[11.5px]">{PROJECT_FILE}</code>.
        </Detail>
      ) : (
        <>
          {caughtUp && <Detail>Ran again with the changes that landed first.</Detail>}
          <Chips>
            {results.map((result) => (
              <Chip key={result.name} passed={result.passed} title={result.command}>
                {result.name} · {seconds(result.durationMs)}
              </Chip>
            ))}
          </Chips>
        </>
      )}
      {failed.map((result) => (
        <details key={result.name} className="mt-2 text-[12px]">
          <summary className="cursor-default text-muted-foreground hover:text-subtle-foreground">
            What {result.name} printed
          </summary>
          <pre className="mt-1.5 max-h-60 overflow-auto rounded-md bg-card p-2.5 font-mono text-[11.5px] leading-[1.5] whitespace-pre-wrap text-subtle-foreground">
            {result.output}
          </pre>
        </details>
      ))}
    </Note>
  )
}

function ReviewNote({ verdict }: { verdict: Verdict }) {
  return (
    <Note icon={ViewIcon} title={verdict.approved ? 'Reviewer approved' : 'Reviewer wants changes'}>
      <Detail>{verdict.summary}</Detail>
      {verdict.notes.length > 0 && (
        <ul className="mt-1.5 list-disc pl-4.5 text-[12px] text-subtle-foreground">
          {verdict.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
    </Note>
  )
}

function CiNote({ checks }: { checks: CiCheck[] }) {
  const failed = checks.filter((check) => !check.passed).length
  return (
    <Note
      icon={GitPullRequestIcon}
      title={failed === 0 ? 'CI passed' : `CI failed ${failed} of ${checks.length}`}
    >
      <Chips>
        {checks.map((check) =>
          check.url ? (
            <LinkChip key={check.name} href={check.url} passed={check.passed}>
              {check.name}
            </LinkChip>
          ) : (
            <Chip key={check.name} passed={check.passed}>
              {check.name}
            </Chip>
          ),
        )}
      </Chips>
    </Note>
  )
}

const TONES = {
  plain: 'bg-raised',
  merged: 'bg-merged-tint [&_.note-title]:text-merged',
  attention: 'bg-attention-tint [&_.note-title]:text-attention',
} as const

/** A setup that's running: what it runs, for how long, and the last line it printed. */
export function SetupProgress({
  command,
  startedAt,
  line,
  onSkip,
}: {
  command: string
  startedAt: number
  line: string | null
  onSkip: (() => void) | null
}) {
  return (
    <Note
      icon={TestTube01Icon}
      title={`Setting up this worktree · ${clock(useClock() - startedAt)}`}
      live
    >
      <Detail>
        <code className="font-mono text-[11.5px]">{command}</code> · the agent starts once it's done
      </Detail>
      {line && (
        <div
          aria-live="polite"
          className="mt-1 truncate font-mono text-[11.5px] text-subtle-foreground"
        >
          {line}
        </div>
      )}
      {onSkip && (
        <Chips>
          <button
            type="button"
            onClick={onSkip}
            className={cn(CHIP, chipTone(undefined), 'hover:brightness-125')}
          >
            Skip setup
          </button>
        </Chips>
      )}
    </Note>
  )
}

function Note({
  icon,
  title,
  tone = 'plain',
  live = false,
  children,
}: {
  icon: IconSvgElement
  title: string
  tone?: keyof typeof TONES
  /** Shimmers while the work it names goes on. */
  live?: boolean
  children?: ReactNode
}) {
  return (
    <div
      className={cn(
        'my-3 grid grid-cols-[auto_1fr] items-start gap-2.5 rounded-xl px-3.5 py-2.75',
        TONES[tone],
      )}
    >
      <Icon icon={icon} size="lg" className="text-subtle-foreground" />
      <div className="min-w-0">
        <div
          className={cn(
            'note-title text-[13px] font-medium',
            live && 'w-fit shimmer motion-reduce:shimmer-none',
          )}
        >
          {title}
        </div>
        {children}
      </div>
    </div>
  )
}

function Detail({ children }: { children: ReactNode }) {
  return (
    <div className="mt-1.5 text-[12px] break-words whitespace-pre-wrap text-muted-foreground">
      {children}
    </div>
  )
}

function Chips({ children }: { children: ReactNode }) {
  return <div className="mt-1.5 flex flex-wrap gap-1.5">{children}</div>
}

const CHIP =
  'inline-flex h-6 items-center gap-1.5 rounded-full px-2.25 text-[12px] whitespace-nowrap'

function chipTone(passed: boolean | undefined): string {
  if (passed === undefined) return 'bg-card text-subtle-foreground'
  return passed ? 'bg-progress-tint text-progress' : 'bg-destructive-tint text-destructive'
}

function Chip({
  passed,
  title,
  children,
}: {
  passed: boolean
  title?: string
  children: ReactNode
}) {
  return (
    <span title={title} className={cn(CHIP, chipTone(passed))}>
      <Icon icon={passed ? Tick02Icon : Cancel01Icon} />
      {children}
    </span>
  )
}

function LinkChip({
  href,
  passed,
  children,
}: {
  href: string
  passed?: boolean
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={() => window.open(href)}
      className={cn(CHIP, chipTone(passed), 'hover:brightness-125')}
    >
      {passed !== undefined && <Icon icon={passed ? Tick02Icon : Cancel01Icon} />}
      {children}
    </button>
  )
}

function seconds(ms: number): string {
  return ms < 60_000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms / 60_000)}m`
}
