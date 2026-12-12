import type { ProjectId } from '@ferro/protocol'
import { CheckmarkCircle02Icon } from '@hugeicons/core-free-icons'
import type { ReactNode } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'

import { ProviderRow, Connected, offered, Working } from './provider-row'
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

/** One step, with what fixes it. */
export function StepView({ step, project }: { step: Step; project: ProjectId | null }) {
  switch (step) {
    case 'git':
      return <GitStep project={project} />
    case 'provider':
      return <ProviderStep project={project} />
  }
}

/** The providers, each with where it's at and the one thing to do next. */
function ProviderStep({ project }: { project: ProjectId | null }) {
  const providers = useSetup((state) => state.readiness?.providers ?? [])
  const github = useSetup((state) => state.readiness?.github ?? null)
  const shown = offered(providers)
  const firstToDo = shown.find((provider) => provider.signedIn !== 'yes')
  const ready = providers.some(isReady)
  return (
    <>
      <StepBody
        title="Connect a provider"
        detail="Its agents do the work you ask for. One is enough."
      />
      <ul className="mt-5 flex flex-col gap-1 text-left">
        {shown.map((provider) => (
          <ProviderRow
            key={provider.provider}
            provider={provider}
            project={project}
            primary={!ready && provider === firstToDo}
          />
        ))}
      </ul>
      {github?.signedIn === 'yes' && github.account !== null && (
        <p className="mt-3 inline-flex items-center justify-center gap-1.5 text-[12px] text-muted-foreground">
          <Icon icon={CheckmarkCircle02Icon} size="sm" className="text-progress" />
          GitHub connected as {github.account}
        </p>
      )}
    </>
  )
}

/** Apple's developer tools, which bring git; macOS asks in a window of its own. */
function GitStep({ project }: { project: ProjectId | null }) {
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
