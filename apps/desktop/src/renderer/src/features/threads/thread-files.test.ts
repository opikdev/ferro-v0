import { describe, expect, it } from 'vitest'

import { lineOf, resolvePath } from './thread-files'

const ROOT = '/work/tree'
const PATHS = new Set(['src/calc.py', 'README.md'])

describe('resolvePath', () => {
  it.each([
    ['src/calc.py', 'src/calc.py'],
    ['./src/calc.py', 'src/calc.py'],
    ['src/calc.py:42', 'src/calc.py'],
    ['src/calc.py:42:7', 'src/calc.py'],
    ['/work/tree/README.md', 'README.md'],
  ])('reads %s as the worktree file %s', (text, path) => {
    expect(resolvePath(text, ROOT, PATHS)).toBe(path)
  })

  it('names nothing for a file the worktree doesn’t have, or for plain code', () => {
    expect(resolvePath('foo.py', ROOT, PATHS)).toBeNull()
    expect(resolvePath('applyTheme', ROOT, PATHS)).toBeNull()
    expect(resolvePath('/elsewhere/src/calc.py', ROOT, PATHS)).toBeNull()
  })
})

describe('lineOf', () => {
  it('reads the line a trailing :42 or :42:7 points at', () => {
    expect(lineOf('src/calc.py:42')).toBe(42)
    expect(lineOf('src/calc.py:42:7')).toBe(42)
    expect(lineOf('src/calc.py')).toBeUndefined()
  })
})
