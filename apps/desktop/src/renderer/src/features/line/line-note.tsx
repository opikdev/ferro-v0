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
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CodeBlock, CodeBlockContent } from '@/components/ui/code-block'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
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
          <Button variant="secondary" size="xs" className={CHIP} onClick={onReview}>
            Review setup
          </Button>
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
      {!result.passed && <Output label="What setup printed" output={result.output} />}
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
        <Output key={result.name} label={`What ${result.name} printed`} output={result.output} />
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
          <Button variant="secondary" size="xs" className={CHIP} onClick={onSkip}>
            Skip setup
          </Button>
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
    <Alert
      // A transcript row, not an interruption: `alert` would read every one out.
      role="note"
      className={cn(
        'my-3 w-auto gap-x-2.5 rounded-xl px-3.5 py-2.75 shadow-none [&>svg]:mt-0 [&>svg]:size-4.5',
        TONES[tone],
      )}
    >
      <Icon icon={icon} size="lg" className="text-subtle-foreground" />
      <div className="col-span-2 min-w-0">
        <AlertTitle
          className={cn(
            'note-title text-[13px] font-medium',
            live && 'w-fit shimmer motion-reduce:shimmer-none',
          )}
        >
          {title}
        </AlertTitle>
        {children}
      </div>
    </Alert>
  )
}

function Detail({ children }: { children: ReactNode }) {
  return (
    <AlertDescription className="mt-1.5 text-[12px] whitespace-pre-wrap text-muted-foreground">
      {children}
    </AlertDescription>
  )
}

/** A quiet pill for the one action a note offers. */
const CHIP =
  'rounded-full bg-card px-2.25 font-normal text-subtle-foreground hover:bg-card hover:text-subtle-foreground hover:brightness-125'

/** A failed step's printout, folded away until the user wants it. */
function Output({ label, output }: { label: string; output: string }) {
  return (
    <Collapsible className="mt-2 text-[12px]">
      <CollapsibleTrigger className="text-muted-foreground hover:text-subtle-foreground">
        {label}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <CodeBlock size="sm" className="mt-1.5 bg-card">
          <CodeBlockContent wrap className="max-h-60 text-subtle-foreground">
            {output}
          </CodeBlockContent>
        </CodeBlock>
      </CollapsibleContent>
    </Collapsible>
  )
}

function Chips({ children }: { children: ReactNode }) {
  return <div className="mt-1.5 flex flex-wrap gap-1.5">{children}</div>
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
  const badge = (
    <Badge tone={passed ? 'progress' : 'destructive'}>
      <Icon icon={passed ? Tick02Icon : Cancel01Icon} />
      {children}
    </Badge>
  )
  if (!title) return badge
  return (
    <Tooltip>
      <TooltipTrigger render={badge} />
      <TooltipContent>{title}</TooltipContent>
    </Tooltip>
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
    <Badge
      // oxlint-disable-next-line jsx-a11y/control-has-associated-label -- The kit part renders the content into this button.
      render={<button type="button" onClick={() => window.open(href)} />}
      tone={passed === undefined ? undefined : passed ? 'progress' : 'destructive'}
      className={cn('hover:brightness-125', passed === undefined && 'bg-card')}
    >
      {passed !== undefined && <Icon icon={passed ? Tick02Icon : Cancel01Icon} />}
      {children}
    </Badge>
  )
}

function seconds(ms: number): string {
  return ms < 60_000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms / 60_000)}m`
}
