import type { Access } from '@ferro/protocol'
import { useEffect } from 'react'

import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ProviderRow, offered } from '@/features/setup/provider-row'
import { checkSetup, isReady, useSetup } from '@/features/setup/readiness'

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
      </Section>
      <Section title="Access">
        <Row
          id="access"
          title="How much agents do without asking"
          detail={`${access.detail} Applies to agents started from now on.`}
        >
          <ToggleGroup
            aria-label="Access"
            value={[access.value]}
            onValueChange={(pressed) => {
              // Pressing the chosen segment again would leave none chosen.
              const next = ACCESS.find((option) => pressed.includes(option.value))
              if (next) saveSettingsNow({ access: next.value })
            }}
          >
            {ACCESS.map((option) => (
              <ToggleGroupItem key={option.value} value={option.value}>
                {option.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Row>
        <Row
          id="tasks-at-once"
          title="Tasks at once, per project"
          detail="How many tasks agents work on together. Each gets its own worktree."
        >
          <ToggleGroup
            aria-label="Tasks at once"
            value={[String(settings.tasksAtOnce)]}
            onValueChange={(pressed) => {
              const next = TASKS_AT_ONCE.find((count) => pressed.includes(String(count)))
              if (next !== undefined) saveSettingsNow({ tasksAtOnce: next })
            }}
          >
            {TASKS_AT_ONCE.map((count) => (
              <ToggleGroupItem key={count} value={String(count)}>
                {count}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Row>
      </Section>
    </Page>
  )
}
