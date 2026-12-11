import { describe, expect, it } from 'vitest'

import { fileLinks } from './file-links'

const ROOT = '/Users/me/.ferro/worktrees/acme'

describe('paths in terminal output', () => {
  it('finds files in the worktree with their line', () => {
    const line = `  at render (${ROOT}/src/app.tsx:12:5)`
    expect(fileLinks(line, ROOT)).toEqual([
      { start: 13, end: 13 + `${ROOT}/src/app.tsx:12:5`.length, path: 'src/app.tsx', line: 12 },
    ])
    expect(fileLinks('error in ./lib/calc.py:3', ROOT)).toEqual([
      { start: 9, end: 24, path: 'lib/calc.py', line: 3 },
    ])
    expect(fileLinks('M  src/theme.ts', ROOT)).toEqual([
      { start: 3, end: 15, path: 'src/theme.ts' },
    ])
    expect(fileLinks('theme.test.ts:40 failed', ROOT)).toEqual([
      { start: 0, end: 16, path: 'theme.test.ts', line: 40 },
    ])
  })

  it('leaves out what is not a worktree file', () => {
    expect(fileLinks('see http://localhost:5173/src/app.tsx', ROOT)).toEqual([])
    expect(fileLinks('on localhost:5173/src/app.tsx', ROOT)).toEqual([])
    expect(fileLinks('/etc/hosts and ../other/a.ts:3', ROOT)).toEqual([])
    expect(fileLinks('version 1.2.3, done.', ROOT)).toEqual([])
    expect(fileLinks('just a word: theme.ts', ROOT)).toEqual([])
  })

  it('stops before punctuation that ends a sentence', () => {
    expect(fileLinks('Wrote src/out.json.', ROOT)).toEqual([
      { start: 6, end: 18, path: 'src/out.json' },
    ])
  })
})
