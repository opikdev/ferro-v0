import type { ProjectId } from '@ferro/protocol'
import { CheckmarkCircle02Icon } from '@hugeicons/core-free-icons'
import type { ReactNode } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Item, ItemActions, ItemContent, ItemGroup, ItemMedia } from '@/components/ui/item'

import { ProviderRow, offered, Working } from './provider-row'
import { isReady, setGitHubLater, useReadinessChecks, useSetup } from './readiness'
import { cancelStep, runStep, useSetupRuns } from './run'

/** What stands between the user and the first thread, in the order it's fixed. */
export type Step = 'provider'

/** What's still in the way, in order; `null` until the first check answers. */
export function useSteps(): Step[] | null {
  const readiness = useSetup((state) => state.readiness)
  if (readiness === null) return null
  const steps: Step[] = []
  if (!readiness.providers.some(isReady)) steps.push('provider')
  return steps
}

/**
 * The AI accounts, each with where it's at and the one thing to do next. Connected ones stay in
 * the list, so another can be added on the way.
 */
export function ProviderSection({ project }: { project: ProjectId | null }) {
  const providers = useSetup((state) => state.readiness?.providers) ?? []
  const github = useSetup((state) => state.readiness?.github ?? null)
  const shown = offered(providers)
  const anyReady = shown.some(isReady)
  // Once one works, picking a project is the main thing left.
  const firstToDo = anyReady ? undefined : shown.find((provider) => provider.signedIn !== 'yes')
  return (
    <section aria-label="Providers" className="mt-5.5 text-left">
      <div className="flex items-baseline gap-2 px-1 pb-1.5 text-[12px] text-faint">
        <span className="font-medium text-subtle-foreground">AI accounts</span>
        <span>{anyReady ? 'add more any time' : 'one is enough'}</span>
      </div>
      <ItemGroup className="gap-1">
        {shown.map((provider) => (
          <ProviderRow
            key={provider.provider}
            provider={provider}
            project={project}
            primary={provider === firstToDo}
          />
        ))}
      </ItemGroup>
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
    <Item
      size="xs"
      className="mt-5.5 flex-nowrap rounded-xl border-0 bg-raised px-3 py-2.5 text-left text-subtle-foreground"
    >
      <ItemMedia>
        <Icon icon={CheckmarkCircle02Icon} className="text-progress" />
      </ItemMedia>
      <ItemContent className="min-w-0 truncate">{children}</ItemContent>
      {detail && <ItemActions className="text-faint">{detail}</ItemActions>}
    </Item>
  )
}

/**
 * Whether git is here, checking every few seconds while it isn't: Apple's developer tools,
 * which bring it, install in a window of their own after the step has ended.
 */
export function useGitInstalled(): boolean {
  const installed = useSetup((state) => state.readiness?.git.installed ?? true)
  useReadinessChecks(null, !installed)
  return installed
}

/** Installs Apple's developer tools, for whatever needs git. */
export function InstallGitButton() {
  const run = useSetupRuns((state) => state.installGit)
  if (run !== undefined && !run.failed) return <Working>Installing</Working>
  return (
    <Button variant="secondary" onClick={() => void runStep('installGit', null)}>
      {run?.failed ? 'Try again' : 'Install git'}
    </Button>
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
      <CardHeader className="gap-0.5 px-0">
        <CardTitle className="text-[15px]">{title}</CardTitle>
        <CardDescription>{detail}</CardDescription>
      </CardHeader>
      {children && (
        <CardContent data-slot="step-actions" className="flex flex-wrap items-center gap-2 px-0">
          {children}
        </CardContent>
      )}
    </>
  )
}
