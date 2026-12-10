import { describe, expect, it } from 'vitest'

import { highlightIn, languageNamed, languageOf } from './highlight'

describe('languageOf', () => {
  it.each([
    ['src/calc.py', 'python'],
    ['apps/web/Page.TSX', 'tsx'],
    ['crates/ferrod/src/lib.rs', 'rust'],
    ['Dockerfile', 'dockerfile'],
    ['docs/notes.md', 'markdown'],
  ])('reads %s as %s', (path, language) => {
    expect(languageOf(path)).toBe(language)
  })

  it('knows nothing of an unfamiliar extension or a bare name', () => {
    expect(languageOf('data.qqq')).toBeUndefined()
    expect(languageOf('LICENSE')).toBeUndefined()
  })
})

describe('languageNamed', () => {
  it('reads a fence’s language by any of its names, in any case', () => {
    expect(languageNamed('ts')).toBe('typescript')
    expect(languageNamed('Python')).toBe('python')
    expect(languageNamed('ansi')).toBe('ansi')
    expect(languageNamed('nonsense')).toBeUndefined()
  })
})

describe('highlightIn', () => {
  it('colours command output by its escape codes and drops the codes', async () => {
    const lines = await highlightIn('\u001b[31mfailed\u001b[0m ok', 'ansi')

    expect(lines?.[0]?.map((token) => token.content).join('')).toBe('failed ok')
    expect(lines?.[0]?.[0]?.color?.toLowerCase()).toBe('#ef8d84')
  })
})
