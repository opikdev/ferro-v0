import type { Access } from '@ferro/protocol'

import { Badge } from '@/components/ui/badge'
import { Segmented } from '@/components/ui/segmented'
import { AGENT_NAMES } from '@/features/agents/names'
import { useAgents } from '@/features/agents/store'

import { NamedAgentsSection } from './named-agents'
import { Page, Row, Section } from './parts'
import { saveSettings, useSettings } from './store'

const ACCESS: readonly { value: Access; label: string; detail: string }[] = [
  { value: 'ask', label: 'Ask', detail: 'Agents ask before every edit and command.' },
  {
    value: 'auto',
    label: 'Auto',
    detail: 'Agents edit and run what their own safety checks allow, and ask about the rest.',
  },
  { value: 'fullAccess', label: 'Full access', detail: 'Agents never ask. Use it in a sandbox.' },
]

export function AgentsPage() {
  const agents = useAgents((state) => state.agents)
  const access = useSettings((state) => state.settings?.access)
  const chosen = ACCESS.find((each) => each.value === access)

  return (
    <Page
      title="Agents and access"
      lead="Ferro drives the coding CLIs you already use and pay for. Nothing is billed through Ferro."
    >
      <Section title="Agents">
        {agents === null && <Row title="Looking for agents…" />}
        {agents?.map((agent) => (
          <Row
            key={agent.runtime}
            title={AGENT_NAMES[agent.runtime]}
            detail={
              agent.problem ??
              `${agent.models.length} ${agent.models.length === 1 ? 'model' : 'models'}`
            }
          >
            {agent.problem === null ? (
              <Badge tone="progress">Ready</Badge>
            ) : (
              <Badge tone="attention">Not ready</Badge>
            )}
          </Row>
        ))}
      </Section>
      <NamedAgentsSection />
      {chosen && (
        <Section title="Access">
          <Row
            title="How much agents do without asking"
            detail={`${chosen.detail} Applies to agents started from now on.`}
          >
            <Segmented
              label="Access"
              value={chosen.value}
              options={ACCESS}
              onChange={(value) => saveSettings({ access: value })}
            />
          </Row>
        </Section>
      )}
    </Page>
  )
}
