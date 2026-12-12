import type { ProjectId } from '@ferro/protocol'
import { CheckmarkCircle02Icon } from '@hugeicons/core-free-icons'
import type { ReactNode } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'

import { CLI_NAMES, ProviderRow, Connected, offered, Working } from './provider-row'
import { isReady, setGitHubLater, useSetup } from './readiness'
import { cancelStep, runStep, useSetupRuns } from './run'

/** What stands between the user and the first thread, in the order it's fixed. */
export type Step = 'git' | 'provider'

/** What's still in the way, in order; `null` until the first check answers. */
export function useSteps(): Step[] | null {
  const readiness = useSetup((state) => state.readiness)
  if (readiness === null) return null
  const steps: Step[] = []
  if (!readiness.git.installed) steps.push('git')
  if (!readiness.providers.some(isReady)) steps.push('provider')
  return steps
}

/**
 * The providers: one line once one is connected, else each with where it's at and the one thing
 * to do next.
 */
export function ProviderSection({ project }: { project: ProjectId | null }) {
  const providers = useSetup((state) => state.readiness?.providers) ?? []
  const github = useSetup((state) => state.readiness?.github ?? null)
  const shown = offered(providers)
  const ready = shown.filter(isReady)
  const [first] = ready
  if (first) {
    const names = ready.map((provider) => CLI_NAMES[provider.provider])
    const who = [first.account, first.plan].filter(Boolean).join(' · ')
    return (
      <DoneLine detail={ready.length === 1 ? who : null}>
        {names.length === 1
          ? `${names[0]} is connected`
          : `${names.slice(0, -1).join(', ')} and ${names.at(-1)} are connected`}
      </DoneLine>
    )
  }
  const firstToDo = shown.find((provider) => provider.signedIn !== 'yes')
  return (
    <section aria-label="Providers" className="mt-5.5 text-left">
      <div className="flex items-baseline gap-2 px-1 pb-1.5 text-[12px] text-faint">
        <span className="font-medium text-subtle-foreground">Providers</span>
        <span>one is enough</span>
      </div>
      <ul className="flex flex-col gap-1">
        {shown.map((provider) => (
          <ProviderRow
            key={provider.provider}
            provider={provider}
            project={project}
            primary={provider === firstToDo}
          />
        ))}
      </ul>
      {github?.signedIn === 'yes' && github.account !== null && (
        <p className="mt-3 flex items-center justify-center gap-1.5 text-[12px] text-muted-foreground">
          <Icon icon={CheckmarkCircle02Icon} size="sm" className="text-progress" />
          GitHub connected as {github.account}
        </p>
      )}
    </section>
  )
}

/** A step that's done: a tick, what's in place, and who or what it is. */
export function DoneLine({ children, detail }: { children: ReactNode; detail: string | null }) {
  return (
    <p className="mt-5.5 flex items-center gap-2 rounded-xl bg-raised px-3 py-2.5 text-left text-[12.5px] text-subtle-foreground">
      <Icon icon={CheckmarkCircle02Icon} className="flex-none text-progress" />
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {detail && <span className="flex-none text-faint">{detail}</span>}
    </p>
  )
}

/** Apple's developer tools, which bring git; macOS asks in a window of its own. */
export function GitStep({ project }: { project: ProjectId | null }) {
  const installed = useSetup((state) => state.readiness?.git.installed ?? false)
  const run = useSetupRuns((state) => state.installGit)
  return (
    <StepBody
      title="Install developer tools"
      detail="Agents need git, which comes with Apple's developer tools. A window from Apple asks to install them."
    >
      {installed ? (
        <Connected />
      ) : run !== undefined && !run.failed ? (
        <Working>Installing</Working>
      ) : (
        <Button onClick={() => void runStep('installGit', project)}>
          {run?.failed ? 'Try again' : 'Install'}
        </Button>
      )}
    </StepBody>
  )
}

/** Never blocks: without GitHub, work merges on this Mac. */
export function GitHubStep({
  installed,
  project,
}: {
  installed: boolean
  project: ProjectId | null
}) {
  const step = installed ? 'signInGitHub' : 'installGitHub'
  const run = useSetupRuns((state) => state[step])
  return (
    <StepBody
      title="Connect GitHub"
      detail="So agents can open pull requests for this project. Without it, work merges on this Mac."
    >
      {run !== undefined && !run.failed ? (
        <>
          <Working>{installed ? 'Finish in your browser' : 'Installing'}</Working>
          {installed && (
            <Button variant="ghost" onClick={() => cancelStep(step)}>
              Cancel
            </Button>
          )}
        </>
      ) : (
        <>
          <Button onClick={() => void runStep(step, project)}>
            {run?.failed ? 'Try again' : installed ? 'Sign in' : 'Install'}
          </Button>
          <Button variant="ghost" onClick={setGitHubLater}>
            Not now
          </Button>
        </>
      )}
    </StepBody>
  )
}

export function StepBody({
  title,
  detail,
  children,
}: {
  title: string
  detail: string
  children?: ReactNode
}) {
  return (
    <>
      <h3 className="text-[15px] font-medium">{title}</h3>
      <p className="mt-0.5 text-[12.5px] text-muted-foreground">{detail}</p>
      {children && (
        <div data-slot="step-actions" className="mt-3 flex flex-wrap items-center gap-2">
          {children}
        </div>
      )}
    </>
  )
}
