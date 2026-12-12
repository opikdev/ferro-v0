import type {
  ProviderReadiness,
  ProjectId,
  Provider,
  SetupStep,
  Terminal,
  TerminalId,
} from '@ferro/protocol'
import { CheckmarkCircle02Icon } from '@hugeicons/core-free-icons'
import { type ReactNode, useId, useState } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from '@/components/ui/item'
import { Spinner } from '@/components/ui/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ProviderLogo } from '@/features/providers/provider-logo'
import { useTerminals } from '@/features/terminals/store'
import { shortPath } from '@/features/terminals/terminal-parts'
import { TerminalScreen } from '@/features/terminals/terminal-screen'
import { cn } from '@/lib/utils'

import { misfit } from './fit'
import { checkSetup } from './readiness'
import { cancelStep, runStep, type StepRun, useSetupRuns } from './run'
import { type SignInHints, signInHints, useStepOutput } from './sign-in-hints'

/** The account people sign in with, which is what they know, not the tool behind it. */
export const ACCOUNT_NAMES: Record<Provider, string> = {
  claude: 'Claude',
  codex: 'ChatGPT',
  antigravity: 'Gemini',
}

/** The tool itself, which Settings names beside its version. */
const CLI_NAMES: Record<Provider, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  antigravity: 'Antigravity',
}

const INSTALL: Record<Provider, SetupStep> = {
  claude: 'installClaude',
  codex: 'installCodex',
  antigravity: 'installAntigravity',
}

const SIGN_IN: Record<Provider, SetupStep> = {
  claude: 'signInClaude',
  codex: 'signInCodex',
  antigravity: 'signInAntigravity',
}

/** Its sign-in page shows a code to paste back, rather than finishing by itself. */
const PASTES_CODE: ReadonlySet<Provider> = new Set(['antigravity'])

const UPDATE: Record<Provider, SetupStep> = {
  claude: 'updateClaude',
  codex: 'updateCodex',
  antigravity: 'updateAntigravity',
}

/** The step a provider needs next: getting it, then a version that works, then signing in. */
function nextStep(provider: ProviderReadiness): SetupStep {
  if (provider.version === null) return INSTALL[provider.provider]
  if (provider.fit.kind !== 'works') return UPDATE[provider.provider]
  return SIGN_IN[provider.provider]
}

/** Every provider, as Ferro can install each: one that's ready first, then one that's here. */
export function offered(providers: readonly ProviderReadiness[]): ProviderReadiness[] {
  return providers.toSorted((a, b) => rank(a) - rank(b))
}

/** Ready, then installed, then not here yet. */
function rank(provider: ProviderReadiness): number {
  if (provider.signedIn === 'yes' && provider.fit.kind === 'works') return 0
  return provider.version === null ? 2 : 1
}

export function ProviderRow({
  provider,
  project,
  primary,
  withVersion = false,
  className,
}: {
  provider: ProviderReadiness
  project: ProjectId | null
  /** The quickest way to a ready provider gets the main button. */
  primary: boolean
  /** Settings says which version is installed and where; the setup screen doesn't need to. */
  withVersion?: boolean
  className?: string
}) {
  const step = nextStep(provider)
  const run = useSetupRuns((state) => state[step])
  const [details, setDetails] = useState(false)
  const running = run !== undefined && !run.failed
  const output = useStepOutput(running ? run.terminal : null)
  const signingIn = running && step.startsWith('signIn')
  const hints = signInHints(output)
  const { status, action } = rowState(provider, step, run, project, primary, withVersion)
  const shown = withVersion && provider.version !== null
  // Signing in can stall on a code to paste, which only the terminal takes.
  const troubled = run !== undefined && (run.failed || step.startsWith('signIn'))
  return (
    <Item className={cn('gap-3 rounded-lg border-0 bg-raised', className)}>
      <ItemMedia className="size-9 rounded-md bg-muted">
        <ProviderLogo provider={provider.provider} className="size-5" />
      </ItemMedia>
      <ItemContent className="min-w-0 gap-0">
        <ItemTitle className="text-[13px] font-normal">
          {ACCOUNT_NAMES[provider.provider]}
        </ItemTitle>
        <ItemDescription className="line-clamp-none truncate text-[12px]">
          {status}
          {signingIn && <HintLinks hints={hints} />}
          {shown && ` · ${CLI_NAMES[provider.provider]} ${provider.version}`}
          {shown && provider.path !== null && (
            <Tooltip>
              <TooltipTrigger render={<span />}>
                {' · '}
                {shortPath(provider.path)}
              </TooltipTrigger>
              <TooltipContent>{provider.path}</TooltipContent>
            </Tooltip>
          )}
          {troubled && (
            <>
              {' · '}
              <Button
                size="xs"
                className="h-auto p-0 font-normal"
                variant="link"
                onClick={() => setDetails(!details)}
              >
                {details ? 'Hide details' : run.failed ? 'Details' : 'Trouble?'}
              </Button>
            </>
          )}
        </ItemDescription>
      </ItemContent>
      <ItemActions>{action}</ItemActions>
      {signingIn && PASTES_CODE.has(provider.provider) && run.terminal !== null && (
        <CodeField terminal={run.terminal} />
      )}
      {troubled && details && <StepTerminal run={run} />}
    </Item>
  )
}

/** Under the name while an install or update runs, which the action beside it already names. */
const TAKES = 'Takes about a minute'

/** What a row says and offers, from the check and the step it's running. */
function rowState(
  provider: ProviderReadiness,
  step: SetupStep,
  run: StepRun | undefined,
  project: ProjectId | null,
  primary: boolean,
  /** Settings names the version and why it won't do; setup just says it needs an update. */
  detailed: boolean,
): { status: string; action: ReactNode } {
  const variant = primary ? 'default' : 'secondary'
  const wrong = misfit(provider)
  if (wrong !== null) {
    if (run?.failed) {
      return {
        status: "Couldn't update",
        action: (
          <Button variant={variant} onClick={() => void runStep(step, project)}>
            Try again
          </Button>
        ),
      }
    }
    if (run !== undefined) return { status: TAKES, action: <Working>Updating</Working> }
    return {
      status: detailed ? wrong : 'Needs an update',
      action: (
        <Button variant={variant} onClick={() => void runStep(step, project)}>
          Update
        </Button>
      ),
    }
  }
  if (provider.signedIn === 'yes') {
    const who = [provider.account, provider.plan].filter(Boolean).join(' · ')
    return { status: who === '' ? 'Signed in' : who, action: <Connected /> }
  }
  const installed = provider.version !== null
  // Installing runs the CLI's own installer; signing in is the user's next click.
  const start = () => void runStep(step, project)
  if (run?.failed) {
    return {
      status: installed ? "Couldn't sign in" : "Couldn't install",
      action: (
        <Button variant={variant} onClick={start}>
          Try again
        </Button>
      ),
    }
  }
  if (run !== undefined && !installed) {
    return { status: TAKES, action: <Working>Installing</Working> }
  }
  if (run !== undefined) {
    return {
      status: PASTES_CODE.has(provider.provider)
        ? 'Sign in on the page, then paste its code'
        : 'Finish in your browser',
      action: (
        <Button variant="secondary" onClick={() => cancelStep(step)}>
          Cancel
        </Button>
      ),
    }
  }
  if (installed && provider.signedIn === 'unknown') {
    return {
      status: "Couldn't check",
      action: (
        <Button variant="secondary" onClick={() => void checkSetup(project)}>
          Retry
        </Button>
      ),
    }
  }
  return {
    status: installed ? 'Not signed in' : 'Not installed',
    action: (
      <Button variant={variant} onClick={start}>
        {installed ? 'Sign in' : 'Install'}
      </Button>
    ),
  }
}

/** The sign-in page, for when the browser didn't open, and the code to type there. */
function HintLinks({ hints }: { hints: SignInHints }) {
  const [copied, setCopied] = useState(false)
  const { url, code } = hints
  return (
    <>
      {url && (
        <>
          {' · '}
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="text-foreground hover:underline"
          >
            Open the page
          </a>
        </>
      )}
      {code && (
        <>
          {' · '}
          <Button
            size="xs"
            className="h-auto p-0 font-normal"
            variant="link"
            onClick={() => void window.ferro.copyText(code).then(() => setCopied(true))}
          >
            {copied ? 'Copied' : 'Copy code'}
          </Button>{' '}
          <span className="font-mono text-foreground">{code}</span>
        </>
      )}
    </>
  )
}

export function Connected() {
  return (
    <span className="inline-flex items-center gap-1.5 text-[12.5px] text-progress">
      <Icon icon={CheckmarkCircle02Icon} />
      Connected
    </span>
  )
}

export function Working({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 text-[12.5px] text-subtle-foreground">
      <Spinner className="motion-reduce:animate-none" />
      <span className="shimmer motion-reduce:shimmer-none">{children}</span>
    </span>
  )
}

/** The code a sign-in page shows, typed into the sign-in that's waiting for it. */
function CodeField({ terminal }: { terminal: TerminalId }) {
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const id = useId()
  const send = () => {
    setSent(true)
    window.ferro
      .request('terminal.write', { terminal, data: `${code.trim()}\r` })
      .catch((error: unknown) => {
        setSent(false)
        console.error('could not send the sign-in code:', error)
      })
  }
  return (
    <form
      className="flex basis-full gap-2 pl-12"
      onSubmit={(event) => {
        event.preventDefault()
        if (code.trim() !== '' && !sent) send()
      }}
    >
      <Field className="flex-1">
        <FieldLabel htmlFor={id} className="sr-only">
          Code from the sign-in page
        </FieldLabel>
        <Input
          id={id}
          value={code}
          onChange={(event) => setCode(event.target.value)}
          placeholder="Paste the code from the page"
          autoComplete="off"
          spellCheck={false}
          disabled={sent}
        />
      </Field>
      {sent ? (
        <Working>Checking</Working>
      ) : (
        <Button type="submit" variant="secondary" disabled={code.trim() === ''}>
          Continue
        </Button>
      )}
    </form>
  )
}

/** A step's terminal, for when it failed or needs something typed. */
function StepTerminal({ run }: { run: StepRun }) {
  const terminal: Terminal | undefined = useTerminals((state) =>
    run.terminal === null ? undefined : state.terminals[run.terminal],
  )
  if (!terminal) return null
  return (
    <div className="flex h-32 basis-full flex-col overflow-hidden rounded-lg bg-background pt-2">
      <TerminalScreen terminal={terminal} />
    </div>
  )
}
