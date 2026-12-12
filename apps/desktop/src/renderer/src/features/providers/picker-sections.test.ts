import type { Agent, ProviderInfo, ProviderModel } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import { type PickerSection, pickerSections, pickerTabs } from './picker-sections'

const model = (id: string, name: string, description: string | null = null): ProviderModel => ({
  id,
  name,
  description,
  efforts: ['low', 'high'],
  defaultEffort: 'low',
})

const CLAUDE: ProviderInfo = {
  provider: 'claude',
  problem: null,
  models: [model('opus', 'Opus 5.5', 'Most capable'), model('haiku', 'Haiku 5.5', 'Fastest')],
  capabilities: { steer: true },
}
const CODEX: ProviderInfo = {
  provider: 'codex',
  problem: null,
  models: [model('gpt', 'GPT-6-Luna', 'Agentic coding')],
  capabilities: { steer: true },
}
const WRITER = { name: 'Copywriter', description: 'Writes the fast release notes' } as Agent

function shown(sections: PickerSection[]) {
  return sections.map((section) => [
    section.label,
    section.items.map((row) =>
      row.kind === 'model'
        ? `${row.model.name}${row.starredAt ? ` @${row.starredAt}` : ''}`
        : row.kind === 'agent'
          ? (row.agent?.name ?? 'No agent')
          : 'Your default',
    ),
  ])
}

const base = {
  providers: [CLAUDE, CODEX],
  agents: [WRITER],
  starred: [],
  query: '',
  withDefault: false,
}

describe('pickerTabs', () => {
  it('lists starred, agents, then providers, and drops a lone tab', () => {
    expect(
      pickerTabs({
        providers: [CLAUDE, CODEX],
        agents: [WRITER],
        starred: [{ provider: 'codex', model: 'gpt', effort: 'high' }],
      }),
    ).toEqual(['starred', 'agents', 'claude', 'codex'])
    expect(pickerTabs({ providers: [CLAUDE], agents: [], starred: [] })).toEqual([])
  })
})

describe('pickerSections', () => {
  it("shows one provider's models, under your default when offered", () => {
    expect(shown(pickerSections({ ...base, tab: 'codex', withDefault: true }))).toEqual([
      [null, ['Your default']],
      ['Codex', ['GPT-6-Luna']],
    ])
  })

  it('shows starred pairs at their effort, skipping ones no longer offered', () => {
    const starred = [
      { provider: 'claude', model: 'opus', effort: 'high' },
      { provider: 'claude', model: 'gone', effort: null },
    ] as const
    expect(shown(pickerSections({ ...base, starred: [...starred], tab: 'starred' }))).toEqual([
      ['Starred', ['Opus 5.5 @high']],
    ])
  })

  it('offers no agent first on the agents tab', () => {
    expect(shown(pickerSections({ ...base, tab: 'agents' }))).toEqual([
      ['Agents', ['No agent', 'Copywriter']],
    ])
  })

  it('searches every provider and the agents, by name, description and provider', () => {
    expect(shown(pickerSections({ ...base, tab: 'claude', query: 'fast' }))).toEqual([
      ['Agents', ['Copywriter']],
      ['Claude', ['Haiku 5.5']],
    ])
    expect(shown(pickerSections({ ...base, tab: 'claude', query: 'codex' }))).toEqual([
      ['Codex', ['GPT-6-Luna']],
    ])
    expect(pickerSections({ ...base, tab: 'claude', query: 'nothing' })).toEqual([])
  })
})
