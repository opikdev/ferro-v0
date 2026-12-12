import { describe, expect, it } from 'vitest'

import { modelName } from './names'

describe('modelName', () => {
  it('uses the provider’s own name for a listed model', () => {
    const models = [
      { id: 'gpt-5.5', name: 'GPT-5.5', description: null, efforts: [], defaultEffort: null },
    ]

    expect(modelName('gpt-5.5', models)).toBe('GPT-5.5')
  })

  it('reads a Claude id as a family and version, and leaves other ids as they are', () => {
    expect(modelName('claude-opus-5-5', [])).toBe('Opus 5.5')
    expect(modelName('claude-haiku-5-5-20261001', [])).toBe('Haiku 5.5')
    expect(modelName('claude-fable-5', [])).toBe('Fable 5')
    expect(modelName('o9-mini', [])).toBe('o9-mini')
  })
})
