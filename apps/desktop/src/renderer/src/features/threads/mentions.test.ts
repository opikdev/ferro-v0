import type { AgentCommand, WorktreeFile } from '@ferro/protocol'
import { describe, expect, it } from 'vitest'

import { activeToken, complete, rankCommands, rankFiles } from './mentions'

describe('activeToken', () => {
  it('opens on @ at the start of a word', () => {
    expect(activeToken('look at @comp', 13)).toEqual({ trigger: '@', query: 'comp', start: 8 })
    expect(activeToken('@', 1)).toEqual({ trigger: '@', query: '', start: 0 })
  })

  it('leaves an address or a finished word alone', () => {
    expect(activeToken('mail a@b.com', 12)).toBeNull()
    expect(activeToken('see @file.ts now', 16)).toBeNull()
  })

  it('takes / only as the first thing in the message', () => {
    expect(activeToken('/comp', 5)).toEqual({ trigger: '/', query: 'comp', start: 0 })
    expect(activeToken('use a/b', 7)).toBeNull()
    expect(activeToken('/compact now', 12)).toBeNull()
  })
})

describe('complete', () => {
  it('replaces the token and leaves the caret after a space', () => {
    const token = { trigger: '@', query: 'comp', start: 8 } as const
    expect(complete('look at @comp please', token, 13, '@src/composer.tsx')).toEqual({
      text: 'look at @src/composer.tsx please',
      caret: 26,
    })
  })
})

function file(path: string, status: WorktreeFile['status'] = null): WorktreeFile {
  return { path, status }
}

describe('rankFiles', () => {
  const files = [
    file('docs/the-composer.md'),
    file('src/features/threads/composer.tsx'),
    file('src/composer.tsx', 'modified'),
    file('src/compose/index.ts'),
    file('README.md'),
  ]
  const paths = (query: string) => rankFiles(files, query).map((each) => each.path)

  it('lists changed files first when nothing is typed', () => {
    expect(paths('')[0]).toBe('src/composer.tsx')
  })

  it('ranks a name that starts with the query above one that only contains it', () => {
    expect(paths('composer')).toEqual([
      'src/composer.tsx',
      'src/features/threads/composer.tsx',
      'docs/the-composer.md',
    ])
  })

  it('matches letters in order across the path', () => {
    expect(paths('srcidx')).toEqual(['src/compose/index.ts'])
    expect(paths('zzz')).toEqual([])
  })
})

function command(name: string, description = ''): AgentCommand {
  return { name, description, hint: null, text: `/${name}` }
}

describe('rankCommands', () => {
  const commands = [
    command('security-review', 'Review the pending changes for security'),
    command('review', 'Review a pull request'),
    command('compact', 'Free up context'),
    command('preview', 'Open the app'),
  ]
  const names = (query: string) => rankCommands(commands, query).map((each) => each.name)

  it('lists everything by name when nothing is typed', () => {
    expect(names('')).toEqual(['compact', 'preview', 'review', 'security-review'])
  })

  it('ranks a name that starts with the query, then one containing it, then a description', () => {
    expect(names('rev')).toEqual(['review', 'preview', 'security-review'])
    expect(names('context')).toEqual(['compact'])
    expect(names('zzz')).toEqual([])
  })
})
