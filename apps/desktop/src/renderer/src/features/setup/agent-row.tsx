import type { AgentReadiness, ProjectId, Runtime, SetupStep, Terminal } from '@ferro/protocol'
import { CheckmarkCircle02Icon, Loading03Icon } from '@hugeicons/core-free-icons'
import { type ReactNode, useState } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { RuntimeLogo } from '@/features/agents/runtime-logo'
import { useTerminals } from '@/features/terminals/store'
import { TerminalScreen } from '@/features/terminals/terminal-screen'
import { cn } from '@/lib/utils'

import { checkSetup } from './readiness'
import { cancelStep, runStep, type StepRun, useSetupRuns } from './run'

/** The tool's own name: the user has to know what to install or sign in to. */
export const CLI_NAMES: Record<Runtime, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  antigravity: 'Antigravity',
}

const INSTALL: Partial<Record<Runtime, SetupStep>> = {
  claude: 'installClaude',
  codex: 'installCodex',
}

const SIGN_IN: Partial<Record<Runtime, SetupStep>> = {
  claude: 'signInClaude',
  codex: 'signInCodex',
}

/**
 * Every agent Ferro can install, and any other that's here: one that's ready first, then one
 * that only needs a sign-in. An agent Ferro can't install shows only once it's here.
 */
export function offered(agents: readonly AgentReadiness[]): AgentReadiness[] {
  return agents
    .filter((agent) => agent.version !== null || INSTALL[agent.runtime] !== undefined)
    .toSorted((a, b) => rank(a) - rank(b))
}

/** Ready, then installed, then not here yet. */
function rank(agent: AgentReadiness): number {
  if (agent.signedIn === 'yes') return 0
  return agent.version === null ? 2 : 1
}

export function AgentRow({
  agent,
  project,
  primary,
  withVersion = false,
  className,
}: {
  agent: AgentReadiness
  project: ProjectId | null
  /** The quickest way to a ready agent gets the main button. */
  primary: boolean
  /** Settings says which version is installed; the setup screen doesn't need to. */
  withVersion?: boolean
  className?: string
}) {
  const installed = agent.version !== null
  const step = installed ? SIGN_IN[agent.runtime] : INSTALL[agent.runtime]
  const run = useSetupRuns((state) => (step ? state[step] : undefined))
  const [details, setDetails] = useState(false)
  const { status, action } = rowState(agent, step, run, project, primary)
  // Signing in can stall on a code to paste, which only the terminal takes.
  const troubled =
    step !== undefined && run !== undefined && (run.failed || step.startsWith('signIn'))
  return (
    <li className={cn('rounded-lg bg-raised px-3 py-2.5', className)}>
      <div className="flex items-center gap-3">
        <span className="grid size-9 flex-none place-items-center rounded-md bg-muted">
          <RuntimeLogo runtime={agent.runtime} className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div>{CLI_NAMES[agent.runtime]}</div>
          <div className="truncate text-[12px] text-muted-foreground">
            {status}
            {withVersion && agent.version !== null && ` · ${agent.version}`}
            {troubled && (
              <>
                {' · '}
                <Button size="inline" variant="link" onClick={() => setDetails(!details)}>
                  {details ? 'Hide details' : run.failed ? 'Details' : 'Trouble?'}
                </Button>
              </>
            )}
          </div>
        </div>
        {action}
      </div>
      {troubled && details && <StepTerminal run={run} />}
    </li>
  )
}

/** What a row says and offers, from the check and the step it's running. */
function rowState(
  agent: AgentReadiness,
  step: SetupStep | undefined,
  run: StepRun | undefined,
  project: ProjectId | null,
  primary: boolean,
): { status: string; action: ReactNode } {
  if (agent.signedIn === 'yes') {
    const who = [agent.account, agent.plan].filter(Boolean).join(' · ')
    return { status: who === '' ? 'Signed in' : who, action: <Connected /> }
  }
  const installed = agent.version !== null
  if (step === undefined) {
    return { status: 'Installed', action: <Note>Sign in from its app</Note> }
  }
  const start = () => void runStep(step, project)
  const variant = primary ? 'default' : 'secondary'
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
    return { status: 'Installing…', action: <Working>Installing</Working> }
  }
  if (run !== undefined) {
    return {
      status: 'Finish in your browser',
      action: (
        <Button variant="secondary" onClick={() => cancelStep(step)}>
          Cancel
        </Button>
      ),
    }
  }
  if (installed && agent.signedIn === 'unknown') {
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
      <Icon icon={Loading03Icon} className="animate-spin motion-reduce:animate-none" />
      {children}
    </span>
  )
}

function Note({ children }: { children: ReactNode }) {
  return <span className="text-[12.5px] text-muted-foreground">{children}</span>
}

/** A step's terminal, for when it failed or needs something typed. */
function StepTerminal({ run }: { run: StepRun }) {
  const terminal: Terminal | undefined = useTerminals((state) =>
    run.terminal === null ? undefined : state.terminals[run.terminal],
  )
  if (!terminal) return null
  return (
    <div className="mt-2 flex h-32 flex-col overflow-hidden rounded-lg bg-background pt-2">
      <TerminalScreen terminal={terminal} />
    </div>
  )
}
