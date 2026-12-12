import type { ProviderInfo, ProviderModel } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import { resolve } from './store'

const OPUS: ProviderModel = {
  id: 'opus',
  name: 'Opus',
  description: null,
  efforts: ['low', 'high'],
  defaultEffort: null,
}
const GPT: ProviderModel = {
  id: 'gpt',
  name: 'GPT',
  description: null,
  efforts: ['low', 'medium'],
  defaultEffort: 'medium',
}
const CLAUDE: ProviderInfo = {
  provider: 'claude',
  problem: null,
  models: [OPUS],
  capabilities: { steer: true },
}
const CODEX: ProviderInfo = {
  provider: 'codex',
  problem: null,
  models: [GPT],
  capabilities: { steer: true },
}

describe('resolve', () => {
  it('keeps a choice the provider can still run', () => {
    expect(resolve([CLAUDE, CODEX], { provider: 'codex', model: 'gpt', effort: 'low' })).toEqual({
      provider: 'codex',
      model: 'gpt',
      effort: 'low',
    })
  })

  it("swaps an effort the model lacks for the model's default", () => {
    expect(resolve([CODEX], { provider: 'codex', model: 'gpt', effort: 'max' })).toEqual({
      provider: 'codex',
      model: 'gpt',
      effort: 'medium',
    })
  })

  it('falls back to the first ready provider when the chosen one has a problem', () => {
    const broken: ProviderInfo = { ...CODEX, problem: 'Codex isn’t signed in' }
    expect(resolve([broken, CLAUDE], { provider: 'codex', model: 'gpt', effort: null })).toEqual({
      provider: 'claude',
      model: 'opus',
      effort: null,
    })
  })

  it('has nothing to offer when no provider is ready', () => {
    expect(resolve([{ ...CLAUDE, models: [] }], null)).toBeNull()
  })
})
