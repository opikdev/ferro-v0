import type { Access } from '@ferro/protocol'
import { GithubIcon } from '@hugeicons/core-free-icons'
import { useEffect } from 'react'

import { Icon } from '@/components/icon'
import { Button } from '@/components/ui/button'
import { Segmented } from '@/components/ui/segmented'
import { ProviderRow, Connected, offered, Working } from '@/features/setup/provider-row'
import { checkSetup, isReady, useSetup } from '@/features/setup/readiness'
import { cancelStep, runStep, useSetupRuns } from '@/features/setup/run'

import { Page, Row, Section, Waiting } from './parts'
import { saveSettingsNow, useSettings } from './store'

interface AccessOption {
  value: Access
  label: string
  detail: string
}

const AUTO: AccessOption = {
  value: 'auto',
  label: 'Auto',
  detail: 'Agents edit and run what their own safety checks allow, and ask about the rest.',
}

const ACCESS: readonly AccessOption[] = [
  { value: 'ask', label: 'Ask', detail: 'Agents ask before every edit and command.' },
  AUTO,
  { value: 'fullAccess', label: 'Full access', detail: 'Agents never ask. Use it in a sandbox.' },
]

const TASKS_AT_ONCE = [1, 2, 3, 4, 5] as const

export function ProvidersPage() {
  const readiness = useSetup((state) => state.readiness)
  const settings = useSettings((state) => state.settings)
  // What's installed and signed in may have changed outside Ferro since the last look.
  useEffect(() => void checkSetup(null), [])

  if (readiness === null || settings === null) {
    return (
      <Page title="Providers">
        <Waiting />
      </Page>
    )
  }
  const shown = offered(readiness.providers)
  const ready = readiness.providers.some(isReady)
  const firstToDo = shown.find((provider) => provider.signedIn !== 'yes')
  const access = ACCESS.find((each) => each.value === settings.access) ?? AUTO

  return (
    <Page
      title="Providers"
      lead="Ferro drives the coding tools you already use and pay for. Nothing is billed through Ferro."
    >
      <Section title="Connected tools">
        <ul className="flex flex-col gap-px">
          {shown.map((provider) => (
            <ProviderRow
              key={provider.provider}
              provider={provider}
              project={null}
              primary={!ready && provider === firstToDo}
              withVersion
              className="rounded-none px-3.5 py-3"
            />
          ))}
        </ul>
        <GitHubRow />
      </Section>
      <Section title="Access">
        <Row
          id="access"
          title="How much agents do without asking"
          detail={`${access.detail} Applies to agents started from now on.`}
        >
          <Segmented
            label="Access"
            value={access.value}
            options={ACCESS}
            onChange={(value) => saveSettingsNow({ access: value })}
          />
        </Row>
        <Row
          id="tasks-at-once"
          title="Tasks at once, per project"
          detail="How many board tasks agents work on together. Each gets its own worktree."
        >
          <Segmented
            label="Tasks at once"
            value={String(settings.tasksAtOnce)}
            options={TASKS_AT_ONCE.map((count) => ({ value: String(count), label: String(count) }))}
            onChange={(value) => saveSettingsNow({ tasksAtOnce: Number(value) })}
          />
        </Row>
      </Section>
    </Page>
  )
}

/** GitHub lets agents open pull requests; without it, work merges on this Mac. */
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
