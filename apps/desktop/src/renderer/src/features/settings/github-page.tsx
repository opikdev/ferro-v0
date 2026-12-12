import { GithubIcon } from '@hugeicons/core-free-icons'
import { useEffect } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { Connected, Working } from '@/features/setup/provider-row'
import { checkSetup, useSetup } from '@/features/setup/readiness'
import { cancelStep, runStep, useSetupRuns } from '@/features/setup/run'

import { Page, Row, Section, Waiting } from './parts'

export function GitHubPage() {
  const github = useSetup((state) => state.readiness?.github ?? null)
  // Sign-in may have changed outside Ferro since the last look.
  useEffect(() => void checkSetup(null), [])
  return (
    <Page title="GitHub" lead="Where agents push branches and open pull requests.">
      {github === null ? (
        <Waiting />
      ) : (
        <Section title="Account">
          <GitHubRow />
        </Section>
      )}
    </Page>
  )
}

/** Without GitHub, work merges on this Mac. */
function GitHubRow() {
  const github = useSetup((state) => state.readiness?.github ?? null)
  const installed = github?.installed ?? false
  const step = installed ? 'signInGitHub' : 'installGitHub'
  const run = useSetupRuns((state) => state[step])
  if (github === null) return null
  const connected = github.signedIn === 'yes'
  const detail = connected
    ? `Signed in as ${github.account ?? 'you'}. Agents open pull requests.`
    : run !== undefined && !run.failed
      ? installed
        ? 'Finish in your browser'
        : 'Installing the GitHub CLI…'
      : 'Lets agents open pull requests. Without it, work merges on this Mac.'
  return (
    <Row
      id="github"
      title={
        <span className="flex items-center gap-3">
          <span className="grid size-9 flex-none place-items-center rounded-md bg-muted">
            <Icon icon={GithubIcon} size="lg" />
          </span>
          <span className="min-w-0">
            GitHub
            <span className="block text-[12px] text-muted-foreground">{detail}</span>
          </span>
        </span>
      }
    >
      {connected ? (
        <Connected />
      ) : run !== undefined && !run.failed ? (
        installed ? (
          <Button variant="secondary" onClick={() => cancelStep(step)}>
            Cancel
          </Button>
        ) : (
          <Working>Installing</Working>
        )
      ) : (
        <Button variant="secondary" onClick={() => void runStep(step, null)}>
          {run?.failed ? 'Try again' : installed ? 'Sign in' : 'Install'}
        </Button>
      )}
    </Row>
  )
}
