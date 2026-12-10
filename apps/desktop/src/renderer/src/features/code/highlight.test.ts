import { describe, expect, it } from 'vitest'

import { languageOf } from './highlight'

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
