import type { Agent, AgentModel } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import { resolve } from './store'

const OPUS: AgentModel = {
  id: 'opus',
  name: 'Opus',
  description: null,
  efforts: ['low', 'high'],
  defaultEffort: null,
}
const GPT: AgentModel = {
  id: 'gpt',
  name: 'GPT',
  description: null,
  efforts: ['low', 'medium'],
  defaultEffort: 'medium',
}
const CLAUDE: Agent = {
  runtime: 'claude',
  problem: null,
  models: [OPUS],
  capabilities: { steer: true },
}
const CODEX: Agent = {
  runtime: 'codex',
  problem: null,
  models: [GPT],
  capabilities: { steer: true },
}

describe('resolve', () => {
  it('keeps a choice the agent can still run', () => {
    expect(resolve([CLAUDE, CODEX], { runtime: 'codex', model: 'gpt', effort: 'low' })).toEqual({
      runtime: 'codex',
      model: 'gpt',
      effort: 'low',
    })
  })

  it("swaps an effort the model lacks for the model's default", () => {
    expect(resolve([CODEX], { runtime: 'codex', model: 'gpt', effort: 'max' })).toEqual({
      runtime: 'codex',
      model: 'gpt',
      effort: 'medium',
    })
  })

  it('falls back to the first ready agent when the chosen one has a problem', () => {
    const broken: Agent = { ...CODEX, problem: 'Codex isn’t signed in' }
    expect(resolve([broken, CLAUDE], { runtime: 'codex', model: 'gpt', effort: null })).toEqual({
      runtime: 'claude',
      model: 'opus',
      effort: null,
    })
  })

  it('has nothing to offer when no agent is ready', () => {
    expect(resolve([{ ...CLAUDE, models: [] }], null)).toBeNull()
  })
})
