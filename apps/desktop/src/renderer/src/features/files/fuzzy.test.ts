import { describe, expect, it } from 'vitest'

import { matchPath, rankPaths } from './fuzzy'

describe('matchPath', () => {
  it('marks the characters it matched', () => {
    expect(matchPath('src/calc.py', 'calc')?.positions).toEqual([4, 5, 6, 7])
    expect(matchPath('src/settings/theme.ts', 'stt')?.positions).toEqual([11, 13, 19])
  })

  it('ignores case and spaces, and refuses what is not there in order', () => {
    expect(matchPath('src/App.tsx', 'APP')).not.toBeNull()
    expect(matchPath('src/app.tsx', 'a pp')).not.toBeNull()
    expect(matchPath('src/app.tsx', 'xa')).toBeNull()
    expect(matchPath('ab', 'ba')).toBeNull()
    expect(matchPath('src/app.tsx', '')).toBeNull()
  })
})

describe('rankPaths', () => {
  it('ranks an exact name, then a name start, then a name, then a path, then letters in order', () => {
    const paths = [
      'docs/calc-notes/readme.md',
      'src/c-a-l-c.ts',
      'src/oldcalc.py',
      'src/calculator.py',
      'calc',
    ]
    expect(rankPaths(paths, 'calc').map((match) => match.path)).toEqual([
      'calc',
      'src/calculator.py',
      'src/oldcalc.py',
      'docs/calc-notes/readme.md',
      'src/c-a-l-c.ts',
    ])
  })

  it('prefers the shorter path between equal matches', () => {
    expect(rankPaths(['a/b/main.rs', 'main.rs'], 'main').map((match) => match.path)).toEqual([
      'main.rs',
      'a/b/main.rs',
    ])
  })
})
